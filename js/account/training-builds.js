const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const table = "user_training_builds";
const failure = kind => Object.assign(new Error(kind), { kind });

function classify(error) {
    if (error.kind) return error.kind;
    const message = error.message || "";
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
    return JSON.stringify(config, (_, value) => value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}

export function createTrainingBuilds() {
    const listeners = new Set();
    let client, state, reader;
    function notify() { for (const listener of listeners) listener(state); }
    function connect(next, user, reason) {
        if (!reason && state && client === next && state.user === user) return;
        reader?.abort();
        client = next;
        state = { user, reason, rows: [], loaded: false, busy: null, error: null };
        notify();
    }
    connect();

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
                state.rows = data;
                state.loaded = true;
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
            return removed;
        });
    }

    async function save({ name, note = "", config }, current) {
        if (!current && state.loaded && state.rows.length >= 100) throw failure("limit");
        name = name.trim();
        if (!name || [...name].length > 30 || [...note].length > 200) throw failure("invalid");
        return run("save", async () => {
            const owner = state;
            const { validateShareConfig } = await import("../training/share-config.js");
            if (owner !== state) return;
            try {
                validateShareConfig(config);
                if (config.skillStone) {
                    const { resolveStone } = await import("../training/skill-loadout.js");
                    await resolveStone(config.skillStone);
                }
            } catch { throw failure("invalidConfig"); }
            if (owner !== state) return;
            if (!current) return client.from(table).insert({ name, note, config }).select().single();
            return client.rpc("update_training_build", {
                p_id: current.id, p_expected_revision: current.revision,
                p_name: name, p_note: note, p_config: config
            });
        }, data => {
            const row = Array.isArray(data) && data.length === 1 ? data[0] : data;
            if (!uuid.test(row?.id) || row.user_id !== state.user || (current && row.id !== current.id)
                || row.revision !== (current?.revision ?? 0) + 1 || row.name !== name
                || (row.note ?? "") !== note || row.config?.v !== config.v || fingerprint(row.config) !== fingerprint(config)) {
                throw failure("unconfirmed");
            }
            state.rows = [row, ...state.rows.filter(item => item.id !== row.id)];
            return row;
        });
    }

    async function remove(id) {
        return run("delete", () => client.from(table).delete().eq("id", id).select("id"), rows => {
            if (rows?.length !== 1 || rows[0].id !== id) throw failure("missing");
            state.rows = state.rows.filter(row => row.id !== id);
            return true;
        });
    }

    return { connect, load, readOne, cancelRead: () => reader?.abort(), save, remove, removeMany, get state() { return state; },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
}

export const trainingBuilds = createTrainingBuilds();
