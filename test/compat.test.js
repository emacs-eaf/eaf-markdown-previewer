const test = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const fromMume = createRequire(require.resolve("@shd101wyy/mume"));

test("round-trip rich HTML with the parser used by Mume", () => {
    const { load } = fromMume("cheerio");
    const $ = load('<article><h1>中文 &amp; Math</h1><table><tr><td>A</td></tr></table></article>');
    $("article").append("<p><b>Update</b></p>");
    const copy = load($.html());
    assert.equal(copy("h1").text(), "中文 & Math");
    assert.equal(copy("table td").text(), "A");
    assert.equal(copy("article p b").text(), "Update");
    assert.match(fromMume("katex").renderToString("x^2"), /class="katex"/);
});
