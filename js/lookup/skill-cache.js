import { skillSnapshot } from "../data/skill-snapshot.js";

const lifetime = 24 * 60 * 60 * 1000;
let opening;

function database() {
    if (!opening) opening = new Promise((resolve, reject) => {
        const request = indexedDB.open("seer-skill-cache", 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore("skills").createIndex("expires", "expires");
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("Skill cache blocked"));
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => db.close();
            resolve(db);
            const store = db.transaction("skills", "readwrite").objectStore("skills");
            const expired = store.index("expires").openKeyCursor(IDBKeyRange.upperBound(Date.now()));
            expired.onsuccess = () => {
                const cursor = expired.result;
                if (!cursor) return;
                store.delete(cursor.primaryKey);
                cursor.continue();
            };
        };
    });
    return opening;
}

export async function loadSkill(id, fetchRecord, snapshot = skillSnapshot) {
    try {
        const skill = await snapshot.detail(id);
        if (skill) return skill;
    } catch {
        // Unpublished skills and unavailable snapshots use the existing API cache.
    }
    if (!globalThis.indexedDB) return fetchRecord();
    let db;
    try {
        const entry = await Promise.race([
            database().then(connection => {
                db = connection;
                return new Promise((resolve, reject) => {
                    const read = db.transaction("skills").objectStore("skills").get(id);
                    read.onsuccess = () => resolve(read.result);
                    read.onerror = () => reject(read.error);
                });
            }),
            new Promise(resolve => setTimeout(resolve, 150)),
        ]);
        if (entry?.expires > Date.now() && String(entry.record?.id) === id) return entry.record;
    } catch {
        // Storage may be disabled. The API remains authoritative.
    }
    const record = await fetchRecord();
    if (db && String(record?.id) === id && record.name) {
        try {
            db.transaction("skills", "readwrite").objectStore("skills")
                .put({ record, expires: Date.now() + lifetime }, id);
        } catch {
            // A closed database must not prevent rendering.
        }
    }
    return record;
}
