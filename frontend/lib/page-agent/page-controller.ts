/**
 * PageController - Autonomous In-Page DOM Actuator & Orchestrator
 * Adapted from @page-agent/page-controller & PolarAssist
 *
 * Coordinates live DOM crawling, LLM planning context, on-screen Virtual Cursor
 * simulation, synthetic event dispatching, and cross-route navigation.
 */

import {
  type InteractiveElementNode,
  scanPageInteractiveElements,
  formatDomForLLM,
  isElementVisible,
} from "./dom-tree";
import { virtualCursor } from "./virtual-cursor";
import { openTodoDrawer, openCopilotModal } from "@/lib/todo-store";

export interface ActionResult {
  success: boolean;
  message: string;
  targetElement?: HTMLElement;
}

export interface DOMActionStep {
  description: string;
  targetRoute?: string;
  domSelector?: string;
  targetIndex?: number;
  actionType: "navigate" | "click" | "input" | "scroll" | "wait" | "custom";
  inputValue?: string;
  cursorTargetLabel?: string;
}

export class PageController {
  private lastElements: InteractiveElementNode[] = [];

  /**
   * Scans and returns the current interactive elements on the active page.
   */
  public scan(): InteractiveElementNode[] {
    this.lastElements = scanPageInteractiveElements();
    return this.lastElements;
  }

  /**
   * Returns formatted DOM summary string for LLM planning context.
   */
  public getDomPromptContext(): string {
    const elements = this.scan();
    return formatDomForLLM(elements);
  }

  /**
   * Finds the first genuinely visible element matching a CSS selector, skipping agent HUD nodes.
   */
  public findVisible(selector: string): HTMLElement | null {
    if (typeof document === "undefined") return null;
    try {
      const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector));
      return (
        candidates.find((el) => isElementVisible(el) && !el.closest('[data-agent-ui="true"]')) ||
        null
      );
    } catch {
      return null;
    }
  }

  /**
   * Resolves a visible HTMLElement by index number, CSS selector, data-agent-target, route, or label.
   */
  public resolveElement(target: number | string | HTMLElement): HTMLElement | null {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return null;
    }

    if (target instanceof HTMLElement) {
      return isElementVisible(target) ? target : null;
    }

    if (typeof target === "number") {
      const elements = this.lastElements.length > 0 ? this.lastElements : this.scan();
      const match = elements.find((e) => e.index === target && isElementVisible(e.element));
      if (match) return match.element;
      const freshMatch = this.scan().find((e) => e.index === target);
      return freshMatch?.element || null;
    }

    if (typeof target === "string") {
      const clean = target.trim();

      // 1. Direct data-agent-target check (visible nodes only — ignores xl:hidden / display:none duplicates)
      const cleanTargetName = clean
        .replace(/^\[data-agent-target=['"]?/, "")
        .replace(/['"]?\]$/, "");
      const byTarget =
        this.findVisible(`[data-agent-target="${cleanTargetName}"]`) ||
        this.findVisible(`[data-agent-target="${clean}"]`);
      if (byTarget) return byTarget;

      // 2. Direct CSS selector check (visible nodes only)
      const bySelector = this.findVisible(clean);
      if (bySelector) return bySelector;

      // 3. Check by ID
      const byId = document.getElementById(clean);
      if (isElementVisible(byId)) return byId;

      // 4. Fuzzy text / route / label search across visible interactive elements
      const elements = this.scan();
      const targetLower = clean.toLowerCase();

      const exactMatch = elements.find(
        (e) =>
          e.dataAgentTarget?.toLowerCase() === targetLower ||
          e.text.toLowerCase() === targetLower ||
          e.ariaLabel?.toLowerCase() === targetLower ||
          e.element.getAttribute("href")?.toLowerCase() === targetLower,
      );
      if (exactMatch) return exactMatch.element;

      const partialMatch = elements.find(
        (e) =>
          (e.dataAgentTarget && e.dataAgentTarget.toLowerCase().includes(targetLower)) ||
          e.text.toLowerCase().includes(targetLower) ||
          (e.ariaLabel && e.ariaLabel.toLowerCase().includes(targetLower)) ||
          (e.placeholder && e.placeholder.toLowerCase().includes(targetLower)),
      );
      if (partialMatch) return partialMatch.element;
    }

    return null;
  }

  /**
   * Resiliently polls for an element to appear in DOM, automatically opening parent menus/drawers if needed.
   */
  public async waitForElement(
    target: number | string | HTMLElement,
    timeoutMs = 1400,
  ): Promise<HTMLElement | null> {
    const immediate = this.resolveElement(target);
    if (immediate) return immediate;

    if (typeof target === "string") {
      // Auto-expand Workspace / Navigation menu when a nav-item-* target lives inside a collapsed dropdown
      if (target.includes("nav-item-")) {
        const menuTrigger = this.findVisible('[data-agent-target="nav-menu-btn"]');
        if (menuTrigger) {
          await virtualCursor.moveToElement(menuTrigger, { label: "Open Menu" });
          await virtualCursor.click(menuTrigger);
          await new Promise((r) => setTimeout(r, 220));
          const afterMenu = this.resolveElement(target);
          if (afterMenu) return afterMenu;
        }
      }

      // Auto-open Tasks drawer when targeting todo-* controls inside it
      if (target.includes("todo-")) {
        openTodoDrawer();
        await new Promise((r) => setTimeout(r, 220));
        const afterDrawer = this.resolveElement(target);
        if (afterDrawer) return afterDrawer;
      }
    }

    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      const el = this.resolveElement(target);
      if (el && isElementVisible(el)) {
        return el;
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    return this.resolveElement(target);
  }

  /**
   * Moves virtual cursor on screen, highlights element, and executes click.
   */
  public async clickElementWithCursor(
    target: number | string | HTMLElement,
    options?: { label?: string; speedMultiplier?: number },
  ): Promise<ActionResult> {
    const element = await this.waitForElement(target, 1200);
    if (!element) {
      return {
        success: false,
        message: `Target element not found in DOM: "${target}"`,
      };
    }

    // 1. Move virtual cursor on screen to element
    const desc =
      options?.label ||
      element.getAttribute("data-agent-target") ||
      element.innerText?.slice(0, 24) ||
      element.tagName.toLowerCase();

    await virtualCursor.moveToElement(element, { label: `Click: ${desc}` });

    // 2. Perform realistic click animation & dispatch events
    await virtualCursor.click(element);
    virtualCursor.clearHighlight();

    return {
      success: true,
      message: `Clicked <${element.tagName.toLowerCase()}> "${desc}"`,
      targetElement: element,
    };
  }

  /**
   * Moves virtual cursor to input element, focuses, and simulates typing text.
   */
  public async inputTextWithCursor(
    target: number | string | HTMLElement,
    text: string,
    options?: { label?: string; speedMultiplier?: number },
  ): Promise<ActionResult> {
    const element = await this.waitForElement(target, 1200);
    if (!element) {
      return {
        success: false,
        message: `Input target element not found: "${target}"`,
      };
    }

    if (element instanceof HTMLSelectElement) {
      await virtualCursor.moveToElement(element, { label: options?.label || "Select option" });
      const wanted = text.trim().toLowerCase();
      const matchedOpt = Array.from(element.options).find(
        (o) =>
          o.value.toLowerCase() === wanted ||
          o.text.toLowerCase() === wanted ||
          o.text.toLowerCase().includes(wanted),
      );
      if (matchedOpt) {
        element.value = matchedOpt.value;
        element.dispatchEvent(new Event("change", { bubbles: true }));
        await virtualCursor.click(element);
        virtualCursor.clearHighlight();
        return {
          success: true,
          message: `Selected "${matchedOpt.text}"`,
          targetElement: element,
        };
      }
      return {
        success: false,
        message: `Option "${text}" not found in select`,
      };
    }

    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      return {
        success: false,
        message: `Target is <${element.tagName.toLowerCase()}>, not an input/textarea/select.`,
      };
    }

    // 1. Move cursor to input box
    await virtualCursor.moveToElement(element, { label: `Type into input` });

    // 2. Type text with simulated keystrokes
    const charSpeed = options?.speedMultiplier ? Math.max(10, 35 / options.speedMultiplier) : 35;
    await virtualCursor.typeText(element, text, charSpeed);
    virtualCursor.clearHighlight();

    return {
      success: true,
      message: `Typed "${text}" into input`,
      targetElement: element,
    };
  }

  /**
   * Scrolls page smoothly with cursor indication.
   */
  public async scrollPage(direction: "up" | "down", pixels = 400): Promise<ActionResult> {
    if (typeof window === "undefined") {
      return { success: false, message: "Window unavailable" };
    }

    const y = direction === "down" ? pixels : -pixels;
    virtualCursor.setBadge(`Scrolling ${direction}...`);
    window.scrollBy({ top: y, behavior: "smooth" });
    await new Promise((r) => setTimeout(r, 450));
    virtualCursor.setBadge(null);

    return {
      success: true,
      message: `Scrolled page ${direction} by ${pixels}px`,
    };
  }

  /**
   * Dispatches global UI actions (Navigation Drawer, Tasks Drawer, Copilot) with visual cursor click.
   */
  public async dispatchGlobalActionWithCursor(actionName: string): Promise<ActionResult> {
    const act = actionName.toLowerCase().replace(/[^a-z_]/g, "");

    switch (act) {
      case "open_todo":
      case "open_tasks":
      case "open_task":
      case "show_tasks": {
        const tasksBtn =
          this.findVisible('[data-agent-target="tasks-btn"]') ||
          this.findVisible('[data-agent-target="workspace-tasks-btn"]');
        if (tasksBtn) {
          await this.clickElementWithCursor(tasksBtn, { label: "Open Tasks Drawer" });
        } else {
          openTodoDrawer();
        }
        return { success: true, message: "Opened Academic Tasks Drawer" };
      }

      case "open_menu":
      case "open_nav":
      case "show_menu": {
        const menuBtn = this.findVisible('[data-agent-target="nav-menu-btn"]');
        if (menuBtn) {
          await this.clickElementWithCursor(menuBtn, { label: "Open Navigation Menu" });
          return { success: true, message: "Opened Navigation Menu" };
        }
        return { success: false, message: "Navigation menu toggle not visible" };
      }

      case "open_copilot": {
        openCopilotModal();
        return { success: true, message: "Opened Copilot HUD" };
      }

      default:
        return { success: false, message: `Unknown global action: ${actionName}` };
    }
  }

  /**
   * Hides the virtual cursor and clears active DOM highlights.
   */
  public dismissCursor(): void {
    virtualCursor.hide();
  }
}

export const pageController = new PageController();
