#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const chromePath =
  process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const outputDir = process.env.VISUAL_OUTPUT_DIR || "/private/tmp/portfolio-visual-check";
const port = Number(process.env.VISUAL_CDP_PORT || 9333);
const root = process.cwd();
const userDataDir = path.join(outputDir, "chrome-profile");
const screenshotPath = path.join(outputDir, "share-projects.png");
const lowerScreenshotPath = path.join(outputDir, "share-projects-lower.png");
const targetUrl = `file://${path.join(root, "share.html")}#projects`;

function loadPlaywright() {
  const candidates = [
    "playwright",
    "/Users/cyan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
  ];

  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (error) {
      // Try the next known runtime location.
    }
  }

  throw new Error("Playwright is required for visual checks but could not be resolved.");
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectWithRetry(chromium) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (error) {
      await delay(100);
    }
  }

  throw new Error("Could not connect to Chrome DevTools Protocol.");
}

async function main() {
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const { chromium } = loadPlaywright();
  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--window-size=1440,1200",
      targetUrl,
    ],
    { stdio: "ignore" }
  );

  let browser;

  try {
    browser = await connectWithRetry(chromium);
    const context = browser.contexts()[0];
    const page = context.pages()[0] || (await context.newPage());

    await page.waitForLoadState("load");
    await delay(700);

    const result = await page.evaluate(() => {
      const projects = document.querySelector("#projects");
      const text = projects?.innerText || "";
      const rect = projects?.getBoundingClientRect();
      const center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);

      return {
        href: window.location.href,
        scrollY: window.scrollY,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        projectsRect: rect
          ? {
              top: rect.top,
              bottom: rect.bottom,
              height: rect.height,
              width: rect.width,
            }
          : null,
        centerText: center?.textContent?.trim().slice(0, 160) || "",
        hasProjectsText:
          text.includes("弘连视频取证工具") &&
          text.includes("雷电 APP 智能分析") &&
          text.includes("雷电汽车取证") &&
          text.includes("Job Agent 求职匹配助手") &&
          text.includes("TaskNest 桌面任务便签") &&
          text.includes("Desktop Pet 桌面互动宠物") &&
          !text.includes("Personal Builds"),
      };
    });

    await page.screenshot({ path: screenshotPath, fullPage: false });

    await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("#projects .project-card"));
      const jobAgentCard = cards.find((card) => card.textContent.includes("Job Agent 求职匹配助手"));
      jobAgentCard?.scrollIntoView({ block: "center" });
    });
    await delay(300);

    const lowerResult = await page.evaluate(() => {
      const jobAgentCard = Array.from(document.querySelectorAll("#projects .project-card")).find((card) =>
        card.textContent.includes("Job Agent 求职匹配助手")
      );
      const taskNestCard = Array.from(document.querySelectorAll("#projects .project-card")).find((card) =>
        card.textContent.includes("TaskNest 桌面任务便签")
      );
      const desktopPetCard = Array.from(document.querySelectorAll("#projects .project-card")).find((card) =>
        card.textContent.includes("Desktop Pet 桌面互动宠物")
      );
      const jobRect = jobAgentCard?.getBoundingClientRect();
      const taskRect = taskNestCard?.getBoundingClientRect();
      const petRect = desktopPetCard?.getBoundingClientRect();

      return {
        scrollY: window.scrollY,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        jobRect: jobRect
          ? {
              top: jobRect.top,
              bottom: jobRect.bottom,
              height: jobRect.height,
              width: jobRect.width,
            }
          : null,
        taskRect: taskRect
          ? {
              top: taskRect.top,
              bottom: taskRect.bottom,
              height: taskRect.height,
              width: taskRect.width,
            }
          : null,
        petRect: petRect
          ? {
              top: petRect.top,
              bottom: petRect.bottom,
              height: petRect.height,
              width: petRect.width,
            }
          : null,
      };
    });

    await page.screenshot({ path: lowerScreenshotPath, fullPage: false });

    if (!result.projectsRect) {
      throw new Error("#projects section was not found.");
    }

    if (result.projectsRect.top > result.viewport.height || result.projectsRect.bottom < 0) {
      throw new Error(`#projects is outside the viewport: ${JSON.stringify(result.projectsRect)}`);
    }

    if (!result.hasProjectsText) {
      throw new Error("Representative project text is missing from #projects.");
    }

    if (
      !lowerResult.jobRect ||
      lowerResult.jobRect.top > lowerResult.viewport.height ||
      lowerResult.jobRect.bottom < 0
    ) {
      throw new Error(`Job Agent card is not visible after scrolling: ${JSON.stringify(lowerResult.jobRect)}`);
    }

    if (
      !lowerResult.taskRect ||
      lowerResult.taskRect.top > lowerResult.viewport.height ||
      lowerResult.taskRect.bottom < 0
    ) {
      throw new Error(`TaskNest card is not visible after scrolling: ${JSON.stringify(lowerResult.taskRect)}`);
    }

    if (
      !lowerResult.petRect ||
      lowerResult.petRect.top > lowerResult.viewport.height ||
      lowerResult.petRect.bottom < 0
    ) {
      throw new Error(`Desktop Pet card is not visible after scrolling: ${JSON.stringify(lowerResult.petRect)}`);
    }

    const screenshotSize = fs.statSync(screenshotPath).size;
    if (screenshotSize < 50000) {
      throw new Error(`Visual screenshot looks blank or too small: ${screenshotSize} bytes.`);
    }

    const lowerScreenshotSize = fs.statSync(lowerScreenshotPath).size;
    if (lowerScreenshotSize < 50000) {
      throw new Error(`Lower visual screenshot looks blank or too small: ${lowerScreenshotSize} bytes.`);
    }

    console.log("Visual checks passed.");
    console.log(`Screenshot: ${screenshotPath}`);
    console.log(`Lower screenshot: ${lowerScreenshotPath}`);
    console.log(
      JSON.stringify(
        {
          scrollY: result.scrollY,
          projectsRect: result.projectsRect,
          centerText: result.centerText,
          lowerScrollY: lowerResult.scrollY,
          jobRect: lowerResult.jobRect,
          taskRect: lowerResult.taskRect,
          petRect: lowerResult.petRect,
        },
        null,
        2
      )
    );
  } finally {
    if (browser) {
      await browser.close();
    }

    chrome.kill("SIGTERM");
  }
}

main().catch((error) => {
  console.error("Visual checks failed:");
  console.error(error.message);
  process.exit(1);
});
