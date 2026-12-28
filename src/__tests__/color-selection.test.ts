import test from "node:test";
import assert from "node:assert/strict";

import { ColorSelection, materialSwatch, parseHex } from "../color-selection";

test("hex entry accepts short and full RGB values and rejects incomplete or invalid colors", () => {
    assert.equal(parseHex(" #AcF "), "#aaccff");
    assert.equal(parseHex("C0FFEE"), "#c0ffee");
    for (const value of ["", "#12", "#abcd", "#12345g", "#12345678", "##abc"]) {
        assert.equal(parseHex(value), null);
    }
});

test("accent shades fall back to their numbered equivalent only when unavailable", () => {
    assert.equal(materialSwatch("Blue", "A200").shade, "A200");
    assert.deepEqual(materialSwatch("Grey", "A200"), materialSwatch("Grey", "200"));
});

test("recent colors keep three distinct previous selections and restore their Material family", () => {
    const colors = new ColorSelection();
    const red = { family: "Red", color: "#f44336" } as const;
    const blue = { family: "Blue", color: "#2196f3" } as const;
    const custom = { color: "#112233" };
    colors.select(red);
    colors.select(blue);
    colors.select(custom);
    colors.select(custom);
    assert.deepEqual(colors.recent, [blue, red, { color: "#ffffff" }]);

    colors.select(red);
    assert.deepEqual(colors.current, red);
    assert.deepEqual(colors.recent, [custom, blue, { color: "#ffffff" }]);
    colors.select({ color: "#010203" });
    assert.deepEqual(colors.recent, [red, custom, blue]);
});
