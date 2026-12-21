import { createAvatarReader, syncPublicAvatar } from "./public-avatars.js";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const table = "user_training_builds";
const failure = kind => Object.assign(new Error(kind), { kind });

export const validCode = code => typeof code === "string" && /^[A-Za-z0-9_-]{16}$/.test(code);
const visibility = ["private","link","public"];
export const restricted = share => share?.publication?.status === "hidden";
export function shortUrl(share) {
    if (!restricted(share) && validCode(share?.share_code) && (["private","link"].includes(share.visibility) ||
        (share.visibility === "public" && (!Object.hasOwn(share,"publication") || share.publication?.status === "published"))))
        return "https://seerinfo.app/training.html?s=" + share.share_code;
}

function validShare(item) {
    return uuid.test(item?.build_id) && validCode(item.share_code) && visibility.includes(item.visibility)
        && (item.publication === null || ["published","withdrawn","hidden"].includes(item.publication?.status));
}

function classify(error) {
    if (error.kind) return error.kind;
    const message = error.message || "";
    for (const kind of ["limit_reached","profile_required","hidden","invalid_text"])
        if (message.includes("training_publication_" + kind)) return kind;
    if (message.includes("training_build_session_invalid")) return "expired";
    if (error.code === "40001" || message.includes("training_build_revision_conflict")) return "conflict";
    if (error.code === "P0002" || message.includes("training_build_not_found")) return "missing";
    if (message.includes("training_build_limit_reached")) return "limit";
    if (error.code === "23514") return "validation";
    if (error.status === 401 || ["PGRST301","PGRST303","28000"].includes(error.code)
        || /jwt expired|not_authenticated|session_invalid|invalid_session|auth_required/i.test(message)) return "expired";
    return "network";
}

// JSONB may reorder keys, including the two stat vectors.
export function fingerprint(config) {
    if (config?.v === 1 && !Object.hasOwn(config, "skills")) config = {...config, v:2, skills:[null,null,null,null]};
    if (config?.v === 2 && !Object.hasOwn(config, "fifthSkill")) config = {...config, v:3, fifthSkill:"auto"};
    if (config?.v === 3 && !Object.hasOwn(config, "skillStone")) config = {...config, v:4, skillStone:null};
    if (config?.v === 4 && !Object.hasOwn(config, "gems")) config = {...config, v:5, gems:[null,null,null]};
    if (config?.v === 5 && !Object.hasOwn(config, "trait")) config = {...config, v:6, trait:null};
    if (config?.v === 6) config = {...config, v:7};
    return JSON.stringify(config, (_, value) => value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}

export function createTrainingBuilds() {
    const listeners = new Set();
    let client, state, reader, batch;
    let markReady;
    const ready = new Promise(resolve => { markReady = resolve; });
    function notify() { for (const listener of listeners) listener(state); }
    function connect(next, user, reason) {
        if ((!reason || reason === state?.reason) && state && client === next && state.user === user) return;
        reader?.abort();
        invalidateBatch();
        state?.lifetime.abort();
        state?.shares.clear();
        if (state) state.rows = [];
        client = next;
        if (client) markReady();
        state = { shareStatus:"idle", shares: new Map(), lifetime: new AbortController(), user, reason, rows: [], loaded: false, busy: null, error: null };
        notify();
    }
    connect();

    // Independent of CRUD. Superseded batches must never replace a confirmed change.
    function invalidateBatch() {
        batch?.controller.abort();
        batch = null;
        if (state?.shareStatus === "loading") state.shareStatus = "idle";
    }

    function refreshShares() {
        if (!state.user) return Promise.resolve(false);
        if (batch) return batch.request;
        const owner = state, controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
        owner.shareStatus = "loading";
        const request = Promise.resolve().then(async () => {
            try {
                signal.throwIfAborted();
                const {data,error} = await client.rpc("get_training_build_shares").abortSignal(signal);
                signal.throwIfAborted();
                if (error || !Array.isArray(data) || !data.every(validShare)) throw failure("network");
                const shares = new Map(data.map(item => [item.build_id,item]));
                if (shares.size !== data.length) throw failure("network");
                owner.shares = shares;
                owner.shareStatus = "ready";
                return true;
            } catch {
                if (!controller.signal.aborted) owner.shareStatus = "failed";
                return false;
            } finally {
                if (batch?.controller === controller) {
                    batch = null;
                    notify();
                }
            }
        });
        batch = {controller,request};
        notify();
        return request;
    }

    // Mutations invalidate older snapshots. Resume an interrupted list read for other rows.
    function changedShares() {
        const interrupted = !!batch;
        invalidateBatch();
        state.shares = new Map(state.shares);
        if (interrupted && state.rows.some(row => !state.shares.has(row.id))) void refreshShares();
    }

    async function plazaSummary() {
        await ready;
        const {data,error} = await client.rpc("get_training_plaza_summary");
        if (error || !Number.isInteger(data?.total_builds) || !Number.isInteger(data.total_authors))
            throw failure("read");
        return data;
    }

    async function listPublic(params, signal) {
        await ready;
        signal.throwIfAborted();
        const {data,error} = await client.rpc("list_public_training_builds",params).abortSignal(signal);
        signal.throwIfAborted();
        if (error || !Array.isArray(data?.items) || !Number.isInteger(data.total)) throw failure("read");
        return data;
    }

    async function shared(code, signal, publicOnly = false) {
        const unavailable = failure("unavailable");
        if (!validCode(code)) throw unavailable;
        await ready;
        signal.throwIfAborted();
        const owner = state;
        const request = AbortSignal.any([signal,owner.lifetime.signal]);
        const {data,error} = await client.rpc("get_shared_training_build",{p_code:code}).abortSignal(request);
        request.throwIfAborted();
        if (error) throw Error("讀取失敗，請檢查連線後重試。");
        if (data?.share_code !== code || !visibility.includes(data.visibility) ||
            (data.visibility === "private" && !owner.user) || !data.config || typeof data.config !== "object")
            throw unavailable;
        if (publicOnly) {
            if (data.visibility !== "public") throw unavailable;
            const {share_code, visibility, config, name, author, description, published_at, updated_at} = data;
            return {share_code, visibility, config, name, author, description, published_at, updated_at};
        }
        return { config:data.config, lifetime:owner.lifetime.signal, source:{share_code:code,visibility:data.visibility} };
    }

    async function setSharing(row, value, name, description) {
        const previous = state.shares.get(row.id);
        if (!previous || !visibility.includes(value)) throw failure("missing");
        if (restricted(previous) && value !== "private") throw failure("hidden");
        const publish = value === "public";
        if (publish && (typeof name !== "string" || !name.trim() || [...name.trim()].length > 30 ||
            typeof description !== "string" || [...description].length > 500)) throw failure("invalid_text");
        const owner = state;
        const matches = item => validShare(item) && item.build_id === row.id && item.share_code === previous.share_code &&
            item.visibility === value && (publish ? item.publication?.status === "published" &&
                item.publication.public_name === name.trim() && item.publication.description === description
                : item.publication?.status !== "published" && (value === "private" || !restricted(item)));
        return run("sharing", async () => {
            try {
                const response = await client.rpc("set_training_build_sharing", {
                    p_id:row.id, p_expected_revision:row.revision, p_visibility:value,
                    p_public_name:publish ? name.trim() : null, p_description:publish ? description : null
                }).abortSignal(AbortSignal.any([owner.lifetime.signal,AbortSignal.timeout(15000)]));
                if (response.error ? classify({...response.error,status:response.status ?? response.error.status}) !== "network" : matches(response.data))
                    return response;
            } catch (error) {
                if (classify(error) !== "network") throw error;
            }
            if (owner !== state) return;
            invalidateBatch();
            owner.shares.delete(row.id);
            if (await refreshShares() && matches(owner.shares.get(row.id))) return {data:owner.shares.get(row.id)};
            throw failure("pending");
        }, item => {
            if (publish) void syncPublicAvatar(client, owner.user);
            state.shares.set(row.id,item);
            changedShares();
            return item;
        });
    }

    async function run(action, operation, accept) {
        if (!state.user) throw failure("expired");
        if (state.busy) throw failure("busy");
        const session = state;
        const reading = action === "load" || action === "read";
        const controller = reading ? new AbortController() : null;
        if (reading) reader = controller;
        state.busy = action;
        state.error = null;
        notify();
        try {
            const query = operation();
            const signal = reading && AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
            const response = await (reading && query.abortSignal ? query.abortSignal(signal) : query);
            if (state !== session || controller?.signal.aborted) return null;
            if (response.error) throw { ...response.error, message: response.error.message, status: response.status ?? response.error.status };
            const data = response.data;
            if (action === "load") {
                if (!Array.isArray(data) || data.some(row => row.user_id !== session.user || !uuid.test(row.id))) throw failure("network");
                state.shares = new Map();
                state.rows = data;
                state.loaded = true;
                void refreshShares();
                return data;
            }
            return accept(data);
        } catch (error) {
            if (state !== session || controller?.signal.aborted) return null;
            state.error = classify(error);
            if (state.error === "expired") connect(client, undefined, "expired");
            throw failure(session.error);
        } finally {
            if (reader === controller) reader = null;
            session.busy = null;
            if (session === state) notify();
        }
    }

    const lists = new WeakMap();
    function load() {
        const owner = state;
        if (!lists.has(owner)) {
            const request = run("load", () => client.from(table).select("*").order("updated_at", { ascending: false }));
            lists.set(owner, request.finally(() => lists.delete(owner)));
        }
        return lists.get(owner);
    }

    async function readOne(id) {
        if (!uuid.test(id)) throw failure("missing");
        return run("read", () => client.from(table).select("*").eq("user_id", state.user).eq("id", id).maybeSingle(), row => {
            if (!row || row.user_id !== state.user || row.id !== id || !Number.isSafeInteger(row.revision) || row.revision < 1)
                throw failure("missing");
            state.shares.delete(id);
            void refreshShares();
            return row;
        });
    }

    async function removeMany(ids) {
        const requested = new Set(ids);
        if (!requested.size || [...requested].some(id => !uuid.test(id) || !state.rows.some(row => row.id === id)))
            throw failure("missing");
        return run("delete", () => client.from(table).delete().eq("user_id", state.user)
            .in("id", [...requested]).select("id"), rows => {
            if (!Array.isArray(rows)) throw failure("unconfirmed");
            const removed = new Set(rows.map(row => row?.id).filter(id => requested.has(id)));
            state.rows = state.rows.filter(row => !removed.has(row.id));
            for (const id of removed) state.shares.delete(id);
            if (removed.size) changedShares();
            return removed;
        });
    }

    async function save({ name, note = "", config, visibility = "link" }, current) {
        if (!current && !["private","link"].includes(visibility)) throw failure("invalid");
        if (!current && state.loaded && state.rows.length >= 100) throw failure("limit");
        name = name.trim();
        if (!name || [...name].length > 30 || [...note].length > 200) throw failure("invalid");
        return run("save", async () => {
            const owner = state;
            const { toV7, resolveGems } = await import("../training/share-config.js");
            if (owner !== state) return;
            try {
                config = toV7(config);
                await Promise.all([
                    resolveGems(config.gems),
                    config.trait && import("../data/training-traits.js").then(({resolveTrait}) => resolveTrait(config.trait)),
                    config.skillStone && import("../training/skill-loadout.js").then(({resolveStone}) => resolveStone(config.skillStone))
                ]);
            } catch { throw failure("invalidConfig"); }
            if (owner !== state) return;
            if (!current) {
                try {
                    const query = client.rpc("create_training_build", {
                        p_name:name, p_note:note, p_config:config, p_visibility:visibility
                    });
                    const signal = AbortSignal.any([owner.lifetime.signal,AbortSignal.timeout(15000)]);
                    const response = await (query.abortSignal ? query.abortSignal(signal) : query);
                    if (response.error && classify({...response.error,status:response.status ?? response.error.status}) === "network")
                        throw failure("unconfirmed");
                    return response;
                } catch (error) {
                    throw classify(error) === "network" ? failure("unconfirmed") : error;
                }
            }
            return client.rpc("update_training_build", {
                p_id: current.id, p_expected_revision: current.revision,
                p_name: name, p_note: note, p_config: config
            });
        }, data => {
            const row = !current ? data?.build : Array.isArray(data) && data.length === 1 ? data[0] : data;
            if (!uuid.test(row?.id) || row.user_id !== state.user || (current && row.id !== current.id)
                || row.revision !== (current?.revision ?? 0) + 1 || row.name !== name
                || (row.note ?? "") !== note || row.config?.v !== config.v || fingerprint(row.config) !== fingerprint(config)) {
                throw failure("unconfirmed");
            }
            if (!current) {
                const share = data?.share;
                if (!validShare(share) || share.build_id !== row.id || share.visibility !== visibility ||
                    share.publication !== null || row.pet_id !== config.pet || typeof row.note !== "string" ||
                    !Number.isInteger(row.quota_slot) || row.quota_slot < 1 || row.quota_slot > 100 ||
                    ![row.created_at,row.updated_at].every(date => typeof date === "string" && Number.isFinite(Date.parse(date))) ||
                    state.rows.some(item => item.id === row.id) ||
                    [...state.shares.values()].some(item => item.build_id !== row.id && item.share_code === share.share_code))
                    throw failure("unconfirmed");
                state.shares.set(row.id,share);
            }
            state.rows = [row, ...state.rows.filter(item => item.id !== row.id)];
            if (!current) changedShares();
            return row;
        });
    }

    async function remove(id) {
        return run("delete", () => client.from(table).delete().eq("id", id).select("id"), rows => {
            if (rows?.length !== 1 || rows[0].id !== id) throw failure("missing");
            state.rows = state.rows.filter(row => row.id !== id);
            state.shares.delete(id);
            changedShares();
            return true;
        });
    }

    return { readAvatar:createAvatarReader(() => client), refreshShares, plazaSummary, listPublic, shared, setSharing, connect, load, readOne, cancelRead: () => reader?.abort(), save, remove, removeMany, get state() { return state; },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
}

export const trainingBuilds = createTrainingBuilds();
