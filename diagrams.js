import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

export const diagramLanguages = new Set(["mermaid", "plantuml", "puml", "vega", "vega-lite"]);

async function plantuml(source) {
    const dir = new URL("./build/", import.meta.resolve("plantuml-cli/package.json"));
    const jar = (await readdir(dir)).find(name => /^plantuml-[\d.]+\.jar$/.test(name));
    if (!jar) throw new Error("PlantUML JAR missing. Run npm ci.");
    if (!source.trimStart().startsWith("@start")) source = "@startuml\n" + source + "\n@enduml";
    // Smetana lays out class diagrams without a separate Graphviz installation.
    source = source.replace(/^@startuml[^\n]*\n/m, "$&!pragma layout smetana\n");
    return new Promise((resolve, reject) => {
        const proc = execFile("java", [
            "-Djava.awt.headless=true", "-DPLANTUML_SECURITY_PROFILE=SANDBOX",
            "-jar", fileURLToPath(new URL(jar, dir)), "-pipe", "-tpng",
            "-nometadata", "-charset", "UTF-8",
        ], { encoding: "buffer", timeout: 15000, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
        (error, png) => {
            if (error || png.toString("ascii", 1, 4) !== "PNG") {
                reject(new Error("PlantUML could not render this diagram. Check Java and the diagram syntax."));
            } else resolve(png);
        });
        proc.stdin.on("error", reject);
        proc.stdin.end(source);
    });
}

async function chart(source, lite) {
    const vega = await import("vega");
    const spec = parse(source, { maxAliasCount: 25 });
    const chart = lite ? (await import("vega-lite")).compile(spec).spec : spec;
    // A preview must not turn a data URL in an untrusted spec into a Node file read.
    const loader = vega.loader();
    loader.load = loader.sanitize = async () => { throw new Error("Use inline chart data"); };
    const view = new vega.View(vega.parse(chart), { loader, renderer: "none", logLevel: vega.None });
    try {
        return await view.toSVG();
    } finally {
        view.finalize();
    }
}

export async function diagram(language, source, theme) {
    let data, mime = "image/svg+xml";
    if (language === "mermaid") {
        const { default: mermaid } = await import("mermaid");
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict",
            theme: theme === "dark" ? "dark" : "default" });
        data = (await mermaid.render("eaf", source)).svg;
    } else if (language === "vega" || language === "vega-lite") {
        data = await chart(source, language === "vega-lite");
    } else {
        mime = "image/png";
        data = await plantuml(source);
    }
    // Keep SVG content in image documents, separate from the preview DOM.
    const url = "data:" + mime + ";base64," + Buffer.from(data).toString("base64");
    return '<div class="' + language + '"><img alt="' + language + ' diagram" src="' + url + '"></div>\n';
}
