import { hasAdvanceStats } from "../data/pet-advance.js";

// Keep section readiness independent of the slowest API call.
export async function loadPetInfoSections({
    petId, isCurrent, fetchDetails, fetchForm, fetchType, fetchRelated,
    onBase, onForm, onType, onSkills, onSkill, onItems, onSoulmarks, onAdvance, onError
}) {
    const start = (section, request, render) => Promise.resolve().then(request).then(value => {
        if (isCurrent()) render(value);
    }, error => {
        if (isCurrent()) onError(section, error);
    });
    const form = start("form", () => fetchForm(petId), onForm);
    let details;
    try {
        details = await fetchDetails(petId);
    } catch (error) {
        if (isCurrent()) onError("base", error);
        return;
    }
    if (!isCurrent()) return;
    onBase(details);
    const skills = Array.isArray(details.skill) ? details.skill : [];
    const soulmarks = Array.isArray(details.soulmark) ? details.soulmark : [];
    const items = skills.map(ref => ref?.skill_activation_item).filter(ref => ref?.id != null);
    const load = (references, resource) => fetchRelated(references, resource, isCurrent);
    // Start the short, independent sections before the long skill queue.
    const advance = details.advance
        ? start("advance", () => hasAdvanceStats(details.advance)
            ? [{ reference: details.advance, record: details.advance }]
            : load([details.advance], "pet_advance"), onAdvance)
        : Promise.resolve();
    await Promise.all([
        form, advance,
        start("soulmarks", () => load(soulmarks, "soulmark"), onSoulmarks),
        start("skills", () => fetchRelated(skills, "skill", isCurrent, onSkill), onSkills),
        start("items", () => load(items, "skill_activation_item"), onItems),
        details.type?.id ? start("type", () => fetchType(details.type.id), onType) : Promise.resolve(),
    ]);
}
