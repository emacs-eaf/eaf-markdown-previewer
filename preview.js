import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import MarkdownIt from "markdown-it";
import abbr from "markdown-it-abbr";
import anchor from "markdown-it-anchor";
import deflist from "markdown-it-deflist";
import { full as emoji } from "markdown-it-emoji";
import footnote from "markdown-it-footnote";
import ins from "markdown-it-ins";
import mark from "markdown-it-mark";
import sub from "markdown-it-sub";
import sup from "markdown-it-sup";
import { tex } from "@mdit/plugin-tex";
import katex from "katex";
import "katex/contrib/mhchem";
import hljs from "highlight.js";
import { fromHtml } from "hast-util-from-html";
import { defaultSchema, sanitize } from "hast-util-sanitize";
import { toHtml } from "hast-util-to-html";
import { diagram, diagramLanguages } from "./diagrams.js";

const require = createRequire(import.meta.url);
const md = new MarkdownIt({ html: true, linkify: true, typographer: true,
    highlight(source, language) {
        return hljs.getLanguage(language) ? hljs.highlight(source, { language }).value : "";
    },
});
const escape = md.utils.escapeHtml;
for (const plugin of [abbr, deflist, emoji, footnote, ins, mark, sub, sup]) md.use(plugin);
md.use(anchor, { slugify: text => text.trim().toLowerCase().replace(/\s+/g, "-") });
md.use(tex, { delimiters: "all", allowInlineWithSpace: true, mathFence: true,
    render: (source, displayMode) => katex.renderToString(source, {
        displayMode, throwOnError: false, trust: false, strict: "ignore", maxSize: 20,
    }),
});

function localLink(url, base) {
    if (!url || url.startsWith("#") || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)) return url;
    try { return new URL(url, base).href; } catch { return url; }
}

// Sanitize authored HTML before combining it with trusted generated math and diagrams.
function cleanHtml(source, base, inline) {
    const closing = inline && source.match(/^<\/([a-z0-9]+)>$/i);
    if (closing) return defaultSchema.tagNames.includes(closing[1].toLowerCase()) ? source : "";
    const tree = sanitize(fromHtml(source, { fragment: true }));
    function resolveLinks(node) {
        for (const prop of ["src", "href"]) {
            if (node.properties?.[prop]) node.properties[prop] = localLink(node.properties[prop], base);
        }
        node.children?.forEach(resolveLinks);
    }
    resolveLinks(tree);
    const result = toHtml(tree);
    return inline ? result.replace(/<\/[a-z0-9]+>$/i, "") : result;
}

const rules = md.renderer.rules;
rules.html_inline = (tokens, i, options, env) => cleanHtml(tokens[i].content, env.base, true);
rules.html_block = (tokens, i, options, env) => cleanHtml(tokens[i].content, env.base, false);
rules.preview = (tokens, i) => tokens[i].content;

let mathjax;
async function mathjaxFormula(source, display) {
    mathjax ??= (await import("mathjax")).default.init({
        loader: { load: ["input/tex", "output/svg", "adaptors/liteDOM"] },
        tex: { packages: ["base", "ams"] }, svg: { fontCache: "none" },
    });
    const engine = await mathjax;
    const result = await engine.tex2svgPromise(source, { display });
    return engine.startup.adaptor.outerHTML(result);
}

async function prepare(tokens, env) {
    for (const [i, token] of tokens.entries()) {
        if (token.type === "link_open" || token.type === "image") {
            const prop = token.type === "image" ? "src" : "href";
            token.attrSet(prop, localLink(token.attrGet(prop), env.base));
        }
        if (token.type === "inline" && tokens[i - 2]?.type === "list_item_open") {
            const first = token.children[0];
            const task = first?.type === "text" && first.content.match(/^\[([ xX])\]\s+/);
            if (task) {
                first.content = first.content.slice(task[0].length);
                const box = new token.constructor("preview", "", 0);
                box.content = '<input type="checkbox" disabled' + (task[1] === " " ? "" : " checked") + "> ";
                token.children.unshift(box);
            }
        }
        if (token.children) await prepare(token.children, env);
        const language = token.type === "fence" && token.info.trim().split(/\s+/)[0].toLowerCase();
        const formula = token.type === "math_inline" || token.type === "math_block";
        try {
            if (diagramLanguages.has(language)) {
                token.content = await diagram(language, token.content, env.theme);
            } else if (language === "mathjax" || (env.mathjax && (formula || language === "math"))) {
                token.content = await mathjaxFormula(token.content, token.type !== "math_inline");
            } else continue;
        } catch (error) {
            token.content = '<p role="alert">' + escape(String(error.message)) +
                "</p><pre><code>" + escape(token.content) + "</code></pre>";
        }
        token.type = "preview";
    }
}

export async function renderMarkdown(source, filename, theme) {
    source = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const front = source.match(/^---[ \t]*\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\n|$)/m);
    const metadata = front?.index === 0 && /^[^#\s][^\n]*?:(?:\s|$)/m.test(front[1]) ? front[1] : "";
    if (metadata) source = source.slice(front[0].length);
    const env = { theme, base: pathToFileURL(filename),
        mathjax: /^math(?:RenderingOption|_rendering_option):\s*["']?mathjax["']?\s*$/im.test(metadata) };
    const tokens = md.parse(source, env);
    await prepare(tokens, env);
    const body = md.renderer.render(tokens, md.options, env);
    const styles = [
        "github-markdown-css/github-markdown-" + theme + ".css",
        "highlight.js/styles/atom-one-" + theme + ".min.css",
        "katex/dist/katex.min.css",
    ].map(file => '<link rel="stylesheet" href="' + escape(pathToFileURL(require.resolve(file)).href) + '">');
    return [
        '<!doctype html><html><head><meta charset="utf-8">',
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'; img-src data: file: https: http:; style-src file: \'unsafe-inline\'; font-src file: data:">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        ...styles,
        '<style>body.markdown-body{margin:auto;padding:24px;max-width:980px;overflow-wrap:anywhere}',
        'body{background:' + (theme === "dark" ? "#0d1117" : "#fff") + '}',
        '.katex-display,mjx-container[display]{display:block;overflow:auto;text-align:center}',
        '.mermaid,.puml,.plantuml,.vega,.vega-lite{text-align:center;margin:1rem auto}</style>',
        '</head><body class="markdown-body">', body, '</body></html>',
    ].join("\n");
}
