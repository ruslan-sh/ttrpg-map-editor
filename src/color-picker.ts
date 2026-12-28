import { ColorSelection, materialSwatch, parseHex, Swatch } from "./color-selection";
import { PALETTE_FAMILIES, shadesForFamily } from "./material-palette";

export interface ColorPickerControls {
    readonly color: string;
    readonly sampling: boolean;
    onChange?: () => void;
    onOpen?: () => void;
    onSamplingChange?: () => void;
    setColor(color: string, mixed?: boolean): void;
    sample(color: string | undefined): void;
    close(): void;
}

function updateSwatch(button: HTMLButtonElement, swatch: Swatch, label: string): void {
    button.style.backgroundColor = swatch.color;
    button.title = `${label} ${swatch.color.toUpperCase()}`;
    button.setAttribute("aria-label", button.title);
}

function swatchButton(swatch: Swatch, label: string, select: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "color-picker__swatch";
    updateSwatch(button, swatch, label);
    button.onclick = select;
    return button;
}

export function initializeColorPicker(
    panel: HTMLElement,
    label: string,
    initialColor: string,
    { popup = false } = {},
): ColorPickerControls {
    const template = document.querySelector<HTMLTemplateElement>("#color-picker-template")!;
    panel.replaceChildren(template.content.cloneNode(true));
    panel.querySelector("span")!.textContent = label;
    const current = panel.querySelector<HTMLButtonElement>(".color-picker__current")!;
    const recent = panel.querySelector<HTMLElement>(".color-picker__recent")!;
    const palette = panel.querySelector<HTMLElement>(".color-picker__palette")!;
    const base = panel.querySelector<HTMLElement>(".color-picker__base")!;
    const shades = panel.querySelector<HTMLElement>(".color-picker__shades")!;
    const shadeOptions = panel.querySelector<HTMLElement>(".color-picker__options")!;
    const custom = panel.querySelector<HTMLButtonElement>(".color-picker__custom")!;
    const picker = panel.querySelector("hex-color-picker")!;
    const hex = panel.querySelector<HTMLInputElement>(".color-picker__input")!;
    const eyedropper = panel.querySelector<HTMLButtonElement>(".color-picker__eyedropper")!;
    palette.id = `${panel.id}-palette`;
    current.setAttribute("aria-controls", palette.id);
    const colors = new ColorSelection(initialColor);
    let open = false;
    let mixed = false;
    let sampling = false;
    let customMode = false;
    let paletteShade = "500";

    function showColor(color: string): void {
        current.style.backgroundColor = color;
        current.classList.toggle("color-picker__mixed", mixed);
        current.title = mixed ? `${label} (mixed)` : `${label} ${color.toUpperCase()}`;
        current.setAttribute("aria-label", current.title);
        hex.value = mixed ? "" : color.toUpperCase();
        hex.placeholder = mixed ? "Mixed" : "";
        hex.removeAttribute("aria-invalid");
    }

    function setSampling(enabled: boolean): void {
        if (sampling === enabled) {
            return;
        }
        sampling = enabled;
        controls.onSamplingChange?.();
        eyedropper.setAttribute("aria-pressed", String(enabled));
    }

    function showOptions(): void {
        const { family, color, shade } = colors.current;
        custom.setAttribute("aria-pressed", String(customMode));
        picker.hidden = !customMode;
        shadeOptions.hidden = customMode || !family;
        for (const [name, button] of families) {
            const swatch = materialSwatch(name, paletteShade);
            updateSwatch(button, swatch, `${name} ${swatch.shade}`);
            button.setAttribute("aria-pressed", String(!customMode && family === name));
        }
        if (customMode) {
            picker.color = color;
        }
        if (!family || customMode) {
            return;
        }
        if (shades.dataset.family !== family) {
            shades.dataset.family = family;
            shades.replaceChildren(...shadesForFamily(family).map((shade) => {
                const swatch = materialSwatch(family, shade);
                const button = swatchButton(swatch, `${family} ${shade}`, () => select(swatch));
                button.dataset.shade = shade;
                return button;
            }));
        }
        for (const button of shades.querySelectorAll("button")) {
            button.setAttribute("aria-pressed", String(button.dataset.shade === shade));
        }
    }

    function select(swatch: Swatch, notify = true): void {
        const changed = mixed || colors.current.color !== swatch.color;
        mixed = false;
        colors.select(swatch);
        paletteShade = swatch.shade ?? paletteShade;
        customMode = !swatch.family;
        setSampling(false);
        showColor(swatch.color);
        showOptions();
        recent.replaceChildren(...colors.recent.map((entry) =>
            swatchButton(entry, "Recent color", () => select(entry)),
        ));
        if (changed && notify) {
            controls.onChange?.();
        }
    }

    const families = PALETTE_FAMILIES.map((family) => {
        const swatch = materialSwatch(family, paletteShade);
        const button = swatchButton(swatch, family, () => select(materialSwatch(family, paletteShade)));
        base.insertBefore(button, custom);
        return [family, button] as const;
    });

    function commitPicker(): void {
        if (open && customMode && picker.color !== colors.current.color) {
            select({ color: picker.color });
        }
    }

    function commitHex(): void {
        const color = parseHex(hex.value);
        if (color && (mixed || color !== colors.current.color)) {
            select({ color });
        } else {
            showColor(colors.current.color);
        }
    }

    function setOpen(visible: boolean): void {
        if (visible) {
            controls.onOpen?.();
            showOptions();
        } else {
            commitPicker();
            setSampling(false);
        }
        open = visible;
        current.setAttribute("aria-expanded", String(open));
        if (!popup) {
            palette.hidden = !open;
        }
    }

    function close(): void {
        if (open) {
            if (popup) {
                palette.hidePopover();
            } else {
                setOpen(false);
            }
        }
    }

    if (popup) {
        palette.hidden = false;
        palette.popover = "auto";
        current.setAttribute("popovertarget", palette.id);
        palette.onbeforetoggle = (event) => setOpen(event.newState === "open");
    } else {
        current.onclick = () => setOpen(!open);
    }
    custom.onclick = () => {
        customMode = true;
        setSampling(false);
        showOptions();
    };
    picker.addEventListener("color-changed", (event) => showColor(event.detail.value));
    document.addEventListener("pointerup", commitPicker);
    document.addEventListener("pointercancel", commitPicker);
    picker.onkeyup = commitPicker;
    hex.oninput = () => hex.setAttribute("aria-invalid", String(!parseHex(hex.value)));
    hex.onblur = commitHex;
    hex.onkeydown = (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            commitHex();
            hex.select();
        }
    };
    if (!popup) {
        eyedropper.onclick = () => setSampling(!sampling);
    } else {
        eyedropper.remove();
    }
    document.addEventListener("pointerdown", (event) => {
        if (!panel.contains(event.target as Node) && !sampling && open) {
            if (document.activeElement === hex) {
                commitHex();
            }
            close();
        }
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && open) {
            if (popup) {
                event.preventDefault();
            }
            showColor(colors.current.color);
            close();
            current.focus();
        }
    });
    showColor(colors.current.color);

    const controls: ColorPickerControls = {
        get color() { return colors.current.color; },
        get sampling() { return sampling; },
        setColor(color, isMixed = false) {
            if (color !== colors.current.color) {
                select({ color }, false);
            }
            mixed = isMixed;
            showColor(color);
        },
        sample(color) {
            if (color) {
                select({ color });
                close();
            }
        },
        close,
    };
    return controls;
}
