"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  COMMAND_PALETTE_OPEN_EVENT,
  QUICK_CAPTURE_OPEN_EVENT,
} from "./workspace-events";

const CommandPalette = dynamic(
  () => import("./command-palette").then((m) => m.CommandPalette),
  { ssr: false }
);

const QuickCaptureModal = dynamic(
  () => import("./quick-capture-modal").then((m) => m.QuickCaptureModal),
  { ssr: false }
);

export function LazyWorkspaceModals() {
  const [commandMounted, setCommandMounted] = React.useState(false);
  const [quickMounted, setQuickMounted] = React.useState(false);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const key = e.key.toLowerCase();

      if (!commandMounted && key === "k" && (e.metaKey || e.ctrlKey)) {
        if (document.querySelector('[role="dialog"]:not([data-portal-popup="true"])')) {
          return;
        }
        e.preventDefault();
        setCommandMounted(true);
      } else if (
        !quickMounted &&
        key === "n" &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        if (document.querySelector('[role="dialog"]:not([data-portal-popup="true"])')) {
          return;
        }
        e.preventDefault();
        setQuickMounted(true);
      }
    };

    const handleOpenCommand = () => setCommandMounted(true);
    const handleOpenQuick = () => setQuickMounted(true);

    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, handleOpenCommand);
    window.addEventListener(QUICK_CAPTURE_OPEN_EVENT, handleOpenQuick);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, handleOpenCommand);
      window.removeEventListener(QUICK_CAPTURE_OPEN_EVENT, handleOpenQuick);
    };
  }, [commandMounted, quickMounted]);

  return (
    <>
      {commandMounted && <CommandPalette autoOpen />}
      {quickMounted && <QuickCaptureModal autoOpen />}
    </>
  );
}
