import { hasNumericAlias, normalizePetQuery } from "../shared/pet-search.js";
export { normalizePetQuery, searchPets as searchTrainingPets } from "../shared/pet-search.js";

// Build once per picker. Converting every name on each keystroke is expensive.
export function createTrainingPetIndex(pets, simplified) {
    const names = pets.map(pet => [pet.name, ...(pet.searchAliases || [])]
        .map(name => normalizePetQuery(name, simplified)));
    return term => {
        const text = term.normalize("NFKC").trim();
        if (!text) return pets;
        if (/^\d+$/.test(text)) {
            const id = Number(text);
            return pets.filter(pet => pet.id === id || hasNumericAlias(pet.searchAliases, text))
                .sort((a, b) => Number(b.id === id) - Number(a.id === id));
        }
        const parts = text.split(/[\s·・•．.\-—_]+/).filter(Boolean).map(part => normalizePetQuery(part, simplified));
        if (!parts.length) return [];
        const exact = [], partial = [], needle = parts.join("");
        names.forEach((aliases, i) => {
            if (aliases.includes(needle)) exact.push(pets[i]);
            else if (aliases.some(name => parts.every(part => name.includes(part)))) partial.push(pets[i]);
        });
        return exact.concat(partial);
    };
}
