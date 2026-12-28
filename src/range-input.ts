export function setRangeValue(range: HTMLInputElement, field: HTMLInputElement, value: number, mixed = false): void {
    range.value = String(value);
    field.value = mixed ? "" : range.value;
    field.placeholder = mixed ? "—" : "";
}

export function bindRange(
    range: HTMLInputElement,
    field: HTMLInputElement,
    onChange: () => void,
    onPreview?: () => void,
): void {
    range.oninput = () => {
        field.placeholder = "";
        field.value = range.value;
        (onPreview ?? onChange)();
    };
    if (onPreview) {
        range.onchange = onChange;
    }
    field.onchange = () => {
        const value = field.valueAsNumber;
        if (!Number.isFinite(value)) {
            field.value = field.placeholder ? "" : range.value;
            return;
        }
        const clamped = Math.max(Number(range.min), Math.min(Number(range.max), Math.round(value)));
        setRangeValue(range, field, clamped);
        onChange();
    };
    field.onkeydown = (event) => {
        if (event.key === "Enter") {
            field.blur();
        }
    };
}
