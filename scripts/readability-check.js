#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const root = process.cwd();
const htmlFiles = ["index.html", "share.html"];
const voidTags = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const errors = [];

function normalizeClasses(raw = "") {
  return raw.split(/\s+/).filter(Boolean);
}

function hasClass(raw, className) {
  return normalizeClasses(raw).includes(className);
}

function attrValue(tag, name) {
  const match = tag.match(new RegExp(`${name}=(["'])(.*?)\\1`, "i"));
  return match ? match[2] : "";
}

function readableText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function checkBalancedTags(file, html, tagName) {
  const opens = (html.match(new RegExp(`<${tagName}\\b`, "gi")) || []).length;
  const closes = (html.match(new RegExp(`</${tagName}>`, "gi")) || []).length;
  if (opens !== closes) {
    errors.push(`${file}: <${tagName}> count ${opens} does not match closing count ${closes}.`);
  }
}

function checkNoNestedReveal(file, html) {
  const tagPattern = /<\/?([a-zA-Z][\w:-]*)([^>]*)>/g;
  const stack = [];
  let match;

  while ((match = tagPattern.exec(html))) {
    const [fullTag, rawTagName, attrs] = match;
    const tagName = rawTagName.toLowerCase();

    if (fullTag.startsWith("</")) {
      for (let index = stack.length - 1; index >= 0; index -= 1) {
        const item = stack.pop();
        if (item.tagName === tagName) {
          break;
        }
      }
      continue;
    }

    const className = attrValue(fullTag, "class");
    const isReveal = hasClass(className, "reveal");
    const revealParent = stack.find((item) => item.isReveal);

    if (isReveal && revealParent) {
      errors.push(
        `${file}: nested .reveal found on <${tagName}> inside <${revealParent.tagName}>. ` +
          "Nested reveal blocks can reserve layout height while transparent, creating blank page areas."
      );
    }

    if (!voidTags.has(tagName) && !fullTag.endsWith("/>")) {
      stack.push({ tagName, isReveal });
    }
  }
}

function checkImageAssets(file, html) {
  const imgPattern = /<img\b[^>]*\bsrc=(["'])(.*?)\1[^>]*>/gi;
  let match;

  while ((match = imgPattern.exec(html))) {
    const src = match[2];
    if (/^(https?:|data:)/i.test(src)) {
      continue;
    }

    const assetPath = path.resolve(root, src.replace(/^\.\//, ""));
    if (!fs.existsSync(assetPath)) {
      errors.push(`${file}: missing image asset ${src}.`);
      continue;
    }

    const size = fs.statSync(assetPath).size;
    if (size < 1024) {
      errors.push(`${file}: image asset ${src} looks too small to be a usable visual.`);
    }
  }
}

function checkUnifiedProjectGrid(file, html) {
  const requiredText = [
    "弘连视频取证工具",
    "雷电 APP 智能分析",
    "雷电汽车取证",
    "Job Agent 求职匹配助手",
    "TaskNest 桌面任务便签",
    "Desktop Pet 桌面互动宠物",
    "Redbook Monitor 小红书账号监控",
    "Electron、React 与 Three.js",
    "Node.js + Express",
    "SQLite",
    "每天 10:00",
    "95/100",
    "41 个",
    "8 个",
    "5 个线稿宠物",
  ];

  requiredText.forEach((text) => {
    if (!html.includes(text)) {
      errors.push(`${file}: missing required portfolio text: ${text}`);
    }
  });

  const projectsMatch = html.match(/<section id="projects" class="section">([\s\S]*?)<\/section>/);
  if (!projectsMatch) {
    errors.push(`${file}: missing visible #projects section.`);
    return;
  }

  const projectGridMatch = projectsMatch[1].match(/<div class="project-grid">([\s\S]*?)<\/div>/);
  if (!projectGridMatch) {
    errors.push(`${file}: missing .project-grid block.`);
    return;
  }

  const ordinaryCardCount = (projectGridMatch[1].match(/<article class="project-card">/g) || []).length;
  if (ordinaryCardCount !== 6) {
    errors.push(`${file}: expected 6 ordinary project cards in .project-grid, found ${ordinaryCardCount}.`);
  }

  const text = readableText(projectsMatch[1]);
  if (text.length < 1250) {
    errors.push(`${file}: #projects has too little readable text (${text.length} chars).`);
  }

  const disallowedHtml = [
    "Personal Builds",
    "personal-projects",
    "personal-project-grid",
    "personal-project-card",
    "project-tags",
    "project-visual",
    "mini-metrics",
    "tasknest-",
    "Job Agent｜",
    "TaskNest｜",
  ];

  disallowedHtml.forEach((item) => {
    if (html.includes(item)) {
      errors.push(`${file}: removed personal-project presentation artifact is still present: ${item}`);
    }
  });
}

function checkRemovedProjectCss() {
  const cssPath = path.join(root, "styles.css");
  if (!fs.existsSync(cssPath)) {
    return;
  }

  const css = fs.readFileSync(cssPath, "utf8");
  const disallowedCss = [
    ".personal-projects",
    ".personal-project-grid",
    ".personal-project-card",
    ".personal-project-featured",
    ".personal-project-copy",
    ".project-tags",
    ".project-visual",
    ".mini-metrics",
    ".tasknest-",
  ];

  disallowedCss.forEach((item) => {
    if (css.includes(item)) {
      errors.push(`styles.css: removed personal-project style is still present: ${item}`);
    }
  });

  if (!/\.project-grid\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(css)) {
    errors.push("styles.css: .project-grid should use a two-column desktop layout.");
  }
}

function checkNoKnownBlankVisuals(file, html) {
  const disallowed = ["job-agent-case-study-01.png"];
  disallowed.forEach((asset) => {
    if (html.includes(asset)) {
      errors.push(`${file}: ${asset} is too sparse for a compact card visual; use a denser crop or visual.`);
    }
  });
}

function checkRevealCss(sourceName, css) {
  const revealBlock = css.match(/\.reveal\s*\{([\s\S]*?)\}/);

  if (!revealBlock) {
    errors.push(`${sourceName}: missing base .reveal block.`);
  } else if (/opacity\s*:\s*0\b/.test(revealBlock[1]) || /translateY\(\s*28px\s*\)/.test(revealBlock[1])) {
    errors.push(
      `${sourceName}: base .reveal must keep content visible. ` +
        "Never hide portfolio content behind scroll-triggered animation."
    );
  }

  if (css.includes("reveal-pending")) {
    errors.push(`${sourceName}: remove reveal-pending. It can hide anchor targets and create blank project sections.`);
  }

  if (/scroll-behavior\s*:\s*smooth\b/.test(css)) {
    errors.push(`${sourceName}: avoid smooth anchor scrolling in this static portfolio; it can mask visual smoke tests.`);
  }
}

function checkRevealFailsafe() {
  const cssPath = path.join(root, "styles.css");
  const jsPath = path.join(root, "main.js");
  const sharePath = path.join(root, "share.html");

  if (!fs.existsSync(cssPath)) {
    errors.push("Missing styles.css.");
    return;
  }

  checkRevealCss("styles.css", fs.readFileSync(cssPath, "utf8"));

  if (fs.existsSync(sharePath)) {
    const share = fs.readFileSync(sharePath, "utf8");
    const inlineStyle = share.match(/<style>([\s\S]*?)<\/style>/i);
    if (!inlineStyle) {
      errors.push("share.html: missing inline <style> block.");
    } else {
      checkRevealCss("share.html inline style", inlineStyle[1]);
    }
  }

  if (!fs.existsSync(jsPath)) {
    errors.push("Missing main.js.");
    return;
  }

  const js = fs.readFileSync(jsPath, "utf8");
  if (js.includes("IntersectionObserver") || js.includes("reveal-pending") || js.includes("scrollIntoView")) {
    errors.push("main.js: do not use scroll-triggered reveal or hash scrolling for core portfolio content.");
  }
}

function checkProjectsAlwaysVisible(file, html) {
  const projectsOpen = html.match(/<section\s+id=(["'])projects\1\s+class=(["'])(.*?)\2/);

  if (!projectsOpen) {
    errors.push(`${file}: missing #projects section with a class attribute.`);
    return;
  }

  if (hasClass(projectsOpen[3], "reveal")) {
    errors.push(`${file}: #projects must not use .reveal; project experience content must always render.`);
  }
}

htmlFiles.forEach((file) => {
  const htmlPath = path.join(root, file);
  if (!fs.existsSync(htmlPath)) {
    errors.push(`Missing ${file}.`);
    return;
  }

  const html = fs.readFileSync(htmlPath, "utf8");
  checkBalancedTags(file, html, "section");
  checkBalancedTags(file, html, "article");
  checkNoNestedReveal(file, html);
  checkProjectsAlwaysVisible(file, html);
  checkImageAssets(file, html);
  checkUnifiedProjectGrid(file, html);
  checkNoKnownBlankVisuals(file, html);
});

checkRevealFailsafe();
checkRemovedProjectCss();

if (errors.length > 0) {
  console.error("Readability checks failed:");
  errors.forEach((error) => console.error(`- ${error}`));
  process.exit(1);
}

console.log("Readability checks passed.");
