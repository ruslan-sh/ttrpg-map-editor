const fs = require("node:fs");
const path = require("path");
const HtmlWebpackPlugin = require("html-webpack-plugin");

function emitLicenses(compiler) {
    const files = [
        ["Map Drawing Tool", "LICENSE"],
        ["Inter", "node_modules/@fontsource-variable/inter/LICENSE"],
        ["Cormorant Garamond", "node_modules/@fontsource/cormorant-garamond/LICENSE"],
        ["JetBrains Mono", "node_modules/@fontsource/jetbrains-mono/LICENSE"],
        ["Neucha", "node_modules/@fontsource/neucha/LICENSE"],
        ["Oswald", "node_modules/@fontsource/oswald/LICENSE"],
        ["Font Awesome Free", "node_modules/@fortawesome/fontawesome-free/LICENSE.txt"],
        ["vanilla-colorful", "node_modules/vanilla-colorful/LICENSE"],
    ];
    compiler.hooks.thisCompilation.tap("Licenses", compilation => {
        const notices = files.map(([name, file]) => {
            const source = path.resolve(__dirname, file);
            compilation.fileDependencies.add(source);
            return name + "\n\n" + fs.readFileSync(source, "utf8").trimEnd();
        });
        const text = notices.join("\n\n" + "=".repeat(72) + "\n\n");
        compilation.emitAsset("licenses.txt", new compiler.webpack.sources.RawSource(text + "\n"));
    });
}

module.exports = {
    entry: "./src/index.ts",
    module: {
        rules: [
            { test: /\.(sa|sc|c)ss$/, use: ["css-loader", "sass-loader"] },
            { test: /\.ts$/, use: "ts-loader", exclude: /node_modules/ },
            { test: /\.js$/, enforce: "pre", use: "source-map-loader" },
        ],
    },
    output: {
        filename: "index.js",
        path: path.resolve(__dirname, "dist"),
        clean: true,
    },
    plugins: [new HtmlWebpackPlugin({ template: "./src/index.ejs" }), emitLicenses],
    resolve: {
        extensions: [".ts", ".js"],
    },
};
