export function createEditionProgressToggle() {
    let enabled = false;
    const bindings = new Set();

    function setEditionProgressOnly(value) {
        const next = Boolean(value), changed = enabled !== next;
        enabled = next;
        for (const binding of bindings) {
            const needsUpdate = binding.input.checked !== next;
            binding.input.checked = next;
            if (changed || needsUpdate) binding.onChange(next);
        }
    }

    function bindEditionProgressToggle(input, onChange) {
        if (!input) return;
        input.checked = enabled;
        bindings.add({ input, onChange });
        input.addEventListener("change", () => setEditionProgressOnly(input.checked));
    }

    return { setEditionProgressOnly, bindEditionProgressToggle };
}

// The four catalog views share their own session-wide preference.
export const { setEditionProgressOnly, bindEditionProgressToggle } = createEditionProgressToggle();
