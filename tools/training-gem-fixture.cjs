// Small local catalog shared by browser tests. Gem JSON and PNGs use the real files.
const ids = [401,402,403,404];
const sha256 = "0".repeat(64);
const manifest = {version:2,revision:sha256,fetchedAt:"2026-01-01",series:[],categories:{}};
const files = {"manifest.json":manifest};
for (const category of ["general","ability","exclusive","skill"]) {
    const entries = manifest.categories[category] = {};
    for (const kind of ["list","full"]) {
        const file = category + "-" + kind + "." + sha256 + ".json";
        const keys = category === "general" ? ids : [];
        entries[kind] = {file,sha256,count:keys.length,ids:keys};
        const records = keys.map(id => {
            const name = "測試刻印 " + id;
            return kind === "list" ? [id,name,null,[1,0,0,0,0,0,1,0]] :
                {id,name,type:{id:3},max_attr_value:{atk:1,sp_atk:0,def:0,sp_def:0,spd:0,hp:0,total:1}};
        });
        files[file] = {version:2,category,records};
    }
}
module.exports = files;
