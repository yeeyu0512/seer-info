import { toast } from "../shared/toast.js";
export const types = { pet: "精靈", skin: "皮膚", mintmark: "刻印", suit: "套裝" };
export const keyOf = row => row.item_type + ":" + row.item_id;
const link = (folder, key) => folder + "/" + key;
const tables = ["user_favorites", "user_collections", "user_collection_items"];
const limits = [250, 10, 750];
const full = ["收藏已達 250 項上限", "收藏夾已達 10 個上限", "分類關聯已達 750 筆上限"];

export function favoriteError(error, index) {
    const code = error?.code;
    if (code === "23514") {
        const i = tables.findIndex(t => error.message?.includes(t + "_limit_reached"));
        return full[i < 0 ? index : i];
    }
    return ({23505: "資料已存在，請檢查是否重複。", 23503: "收藏或收藏夾已失效，請重新整理。",
        42501: "沒有操作權限，請重新登入。"})[code] || "無法同步收藏，請稍後重試。";
}

const expired = error => ["PGRST301", "PGRST303"].includes(error?.code) || error?.status === 401;
const empty = (status, user) => ({ status, user, items: new Map(), folders: new Map(), links: new Set(), busy: false });
export function createFavorites() {
    let state = empty("loading"), client, generation = 0;
    const listeners = new Set();
    function publish(next) {
        state = next;
        for (const fn of listeners) fn(state);
    }
    async function connect(db, user, force = false) {
        if (!force && state.user === user && (user || state.status === "guest")) return;
        client = db;
        const token = ++generation;
        publish(empty(user ? "loading" : "guest", user));
        if (!user) return;
        try {
            const [items, folders, links] = await Promise.all(tables.map(async (table, i) => {
                const rows = [];
                while (rows.length < limits[i]) {
                    const { data, error, count } = await db.from(table)
                        .select(["item_type,item_id,created_at", "id,name", "collection_id,item_type,item_id"][i], { count: "exact" })
                        .eq("user_id", user).order("quota_slot").range(rows.length, rows.length + 199);
                    if (token !== generation) return [];
                    if (error) throw error;
                    rows.push(...data);
                    if (count != null && rows.length >= count) break;
                    if (!data.length) {
                        if (count != null) throw new Error("Incomplete favorites");
                        break;
                    }
                }
                return rows;
            }));
            if (token === generation) publish({ ...empty("ready", user),
                items: new Map(items.map(r => [keyOf(r), r])),
                folders: new Map(folders.map(r => [r.id, r.name])),
                links: new Set(links.map(r => link(r.collection_id, keyOf(r)))) });
        } catch (error) {
            if (token === generation && expired(error)) return connect(client);
            if (token === generation) publish({ ...empty("error", user), error: favoriteError(error) });
        }
    }
    function memberships(key) {
        return [...state.folders.keys()].filter(id => state.links.has(link(id, key)));
    }
    async function change(action, args) {
        const error = await write(action, args);
        if (error) toast(error, full.includes(error) ? "warning" : "error");
        return error;
    }
    async function write(action, { key, folder, name, confirmed } = {}) {
        const prev = state, user_id = prev.user, token = generation;
        if (prev.status !== "ready" || prev.busy) return;
        const items = new Map(prev.items), folders = new Map(prev.folders), links = new Set(prev.links);
        const index = action === "favorite" ? 0 : action === "classify" ? 2 : 1;
        let row = { user_id }, remove = false;
        if (index !== 1) {
            const [item_type, id] = key.split(":");
            if (!Object.hasOwn(types, item_type) || !Number.isSafeInteger(+id) || +id <= 0) return;
            row = { user_id, item_type, item_id: +id };
        }
        if (index === 0) {
            remove = items.has(key);
            if (remove) {
                const ids = memberships(key);
                if (ids.length && !confirmed) return "取消收藏會一併移除所有分類。";
                items.delete(key);
                ids.forEach(id => links.delete(link(id, key)));
            } else items.set(key, row);
        } else if (index === 2) {
            if (!folders.has(folder) || !items.has(key)) return "分類已失效";
            row.collection_id = folder;
            remove = links.delete(link(folder, key));
            if (!remove) links.add(link(folder, key));
        } else {
            if (action !== "create" && !folders.has(folder)) return;
            if (action === "delete") {
                remove = true;
                folders.delete(folder);
                for (const value of links) if (value.startsWith(folder + "/")) links.delete(value);
                row.id = folder;
            } else {
                name = name.trim();
                if (!name || [...name].length > 20 || /\p{Cc}/u.test(name)) return "請輸入 1～20 字，不含控制字元。";
                folders.set(folder, name);
                row.name = name;
            }
        }
        if ([items, folders, links][index].size > limits[index]) return full[index];
        publish({ ...prev, items, folders, links, busy: true });
        try {
            const table = client.from(tables[index]);
            const query = remove ? table.delete().match(row) : action === "rename"
                ? table.update({ name }).match({ user_id, id: folder }) : table.insert(row);
            const { data, error } = await query.select(index === 1 ? "id,name" : index === 0 ? "item_type,item_id,created_at" : "collection_id").single();
            if (generation !== token) return;
            if (error || !data) throw error;
            if (action === "create") { folders.delete(undefined); folders.set(data.id, data.name); }
            if (!index && !remove) items.set(key, data);
            publish({ ...state, busy: false });
            const icon = action === "favorite" ? (remove ? "unfavorite" : "favorite")
                : action === "classify" ? (remove ? "remove" : "add") : action;
            toast({
                favorite: remove ? "已取消收藏" : "已加入收藏",
                classify: remove ? "已移出收藏夾" : "已加入收藏夾",
                create: "已建立收藏夾", rename: "已重新命名收藏夾", delete: "已刪除收藏夾"
            }[action], "success", icon);
        } catch (error) {
            if (generation !== token) return;
            if (expired(error)) {
                toast("登入已失效，請重新登入。", "error");
                await connect(client);
                return;
            }
            publish(prev);
            return favoriteError(error, index);
        }
    }
    async function batch(action, selection, destinations = []) {
        const prev = state, token = generation;
        if (prev.status !== "ready" || prev.busy) return;
        const keys = [...new Set(selection)], folders = [...new Set(destinations)];
        const labels = { add: "加入收藏夾", remove: "移出收藏夾", unfavorite: "取消收藏" };
        if (!keys.length || !Object.hasOwn(labels, action) || keys.some(k => !prev.items.has(k))
            || folders.some(id => !prev.folders.has(id)) || (action === "add" && !folders.length)
            || (action === "remove" && folders.length !== 1)) return;

        const items = new Map(prev.items), links = new Set(prev.links);
        const failed = new Set(keys);
        const index = action === "unfavorite" ? 0 : 2;
        let reason = "";
        publish({ ...prev, busy: true });
        try {
            if (action === "add") {
                const rows = [];
                for (const key of keys) {
                    const { item_type, item_id } = items.get(key);
                    const missing = folders.filter(id => !links.has(link(id, key)));
                    if (!missing.length) failed.delete(key);
                    for (const collection_id of missing) rows.push({ user_id: prev.user, collection_id, item_type, item_id });
                }
                if (links.size + rows.length > limits[2]) reason = full[2];
                else if (rows.length) {
                    const { data, error } = await client.from(tables[2]).insert(rows).select("collection_id,item_type,item_id");
                    if (error) throw error;
                    for (const row of data) links.add(link(row.collection_id, keyOf(row)));
                    for (const key of keys) if (folders.every(id => links.has(link(id, key)))) failed.delete(key);
                }
            } else {
                // Each type is an independent statement. Keep confirmed changes if a later group fails.
                const groups = Map.groupBy(keys.map(key => items.get(key)), row => row.item_type);
                for (const [item_type, rows] of groups) {
                    const ids = rows.map(row => row.item_id);
                    const match = { user_id: prev.user, item_type };
                    if (index === 2) match.collection_id = folders[0];
                    const { data, error } = await client.from(tables[index]).delete().match(match)
                        .in("item_id", ids).select("item_type,item_id");
                    if (generation !== token) return;
                    if (error) throw error;
                    for (const row of data) {
                        const key = keyOf(row);
                        failed.delete(key);
                        if (index === 0) items.delete(key);
                        for (const id of index === 0 ? memberships(key) : folders) links.delete(link(id, key));
                    }
                }
            }
        } catch (error) {
            if (generation !== token) return;
            if (expired(error)) {
                toast("登入已失效，請重新登入。", "error");
                await connect(client);
                return;
            }
            reason = favoriteError(error, index);
        }
        if (generation !== token) return;
        publish({ ...prev, items, links });
        const summary = labels[action] + "完成 " + (keys.length - failed.size) + " 項";
        toast(summary + (failed.size ? "，未完成 " + failed.size + " 項。" + reason : ""),
            failed.size ? "warning" : "success", failed.size ? undefined : action);
        return failed;
    }
    return { connect, change, batch, memberships, get state() { return state; },
        retry: () => connect(client, state.user, true),
        subscribe(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); } };
}
export const favorites = createFavorites();
