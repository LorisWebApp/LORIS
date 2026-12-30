import { useState } from "react";
import {
  Accessibility,
  AlignLeft,
  Check,
  RotateCcw,
  Settings2,
  Type,
  X,
} from "lucide-react";

import type { Preferences } from "../../services/preferences.service";
import { DEFAULT_PREFERENCES } from "../../services/preferences.service";
import { FONT_SCALES } from "./ReaderControls";

interface ReaderSettingsPanelProps {
  prefs: Preferences;
  onUpdate: (change: (preferences: Preferences) => Preferences) => boolean;
  onClose: () => void;
}

const THEMES = [
  {
    value: "light",
    label: "Light",
    background: "#FFFFFF",
    border: "#DCE5E2",
    text: "#092F2C",
  },
  {
    value: "sepia",
    label: "Sepia",
    background: "#F4ECD8",
    border: "#D8C9A8",
    text: "#3B2F1D",
  },
  {
    value: "dark",
    label: "Dark",
    background: "#0A3D42",
    border: "#245C60",
    text: "#F0FAFB",
  },
  {
    value: "green",
    label: "Green",
    background: "#EDF5E9",
    border: "#C9DDC8",
    text: "#203D2A",
  },
] as const;

const FONT_FAMILIES = [
  { value: "serif", label: "Serif", description: "Traditional book style" },
  { value: "sans", label: "Sans serif", description: "Clean and modern" },
  { value: "system", label: "System", description: "Use your device font" },
] as const;

const LINE_SPACINGS = [
  { value: "compact", label: "Compact" },
  { value: "normal", label: "Normal" },
  { value: "relaxed", label: "Relaxed" },
] as const;

const TEXT_SIZES = [
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
  { value: "larger", label: "Largest" },
] as const;

const selectClass =
  "w-full rounded-xl border border-[#DBE9E5] bg-white px-3 py-2.5 text-sm text-[#092F2C] outline-none transition focus:border-[#0B7A63] focus:ring-2 focus:ring-[#0B7A63]/15";

const sectionClass = "border-b border-[#DBE9E5] py-5 last:border-b-0";

export function ReaderSettingsPanel({
  prefs: savedPrefs,
  onUpdate,
  onClose,
}: ReaderSettingsPanelProps) {
  // Changes are made to a local draft and only applied to the reader when
  // "Done" is pressed. Closing with the X or the backdrop discards them.
  const [prefs, setPrefs] = useState<Preferences>(savedPrefs);

  const updateReading = <K extends keyof Preferences["reading"]>(
    key: K,
    value: Preferences["reading"][K],
  ) => {
    setPrefs((current) => ({
      ...current,
      reading: {
        ...current.reading,
        [key]: value,
      },
    }));
  };

  const updateAccessibility = <K extends keyof Preferences["accessibility"]>(
    key: K,
    value: Preferences["accessibility"][K],
  ) => {
    setPrefs((current) => ({
      ...current,
      accessibility: {
        ...current.accessibility,
        [key]: value,
      },
    }));
  };

  const resetReadingSettings = () => {
    setPrefs((current) => ({
      ...current,
      reading: { ...DEFAULT_PREFERENCES.reading },
      accessibility: { ...DEFAULT_PREFERENCES.accessibility },
    }));
  };

  const applyAndClose = () => {
    onUpdate((current) => ({
      ...current,
      reading: { ...prefs.reading },
      accessibility: { ...prefs.accessibility },
    }));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end bg-[#05201E]/50"
      role="presentation"
      onMouseDown={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="reader-settings-title"
        className="flex h-full w-full max-w-[440px] flex-col overflow-hidden bg-[#F3FBF9] shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-center justify-between bg-[#05201E] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
              <Settings2 size={20} aria-hidden />
            </div>

            <div>
              <h2
                id="reader-settings-title"
                className="m-0 font-serif text-xl font-semibold"
              >
                Reader settings
              </h2>

              <p className="m-0 mt-0.5 text-xs text-white/65">
                Customise your reading experience
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close reader settings"
            className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
          >
            <X size={20} aria-hidden />
          </button>
        </header>

        {/* Settings content */}
        <div className="flex-1 overflow-y-auto px-5 pb-8">
          {/* Typography */}
          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-2">
              <Type size={18} className="text-[#0B7A63]" aria-hidden />

              <h3 className="m-0 text-sm font-semibold text-[#092F2C]">
                Typography
              </h3>
            </div>

            {/* Font family */}
            <div className="mb-5">
              <label
                htmlFor="reader-font-family"
                className="mb-2 block text-sm font-medium text-[#092F2C]"
              >
                Font family
              </label>

              <select
                id="reader-font-family"
                className={selectClass}
                value={prefs.reading.fontFamily}
                onChange={(event) =>
                  updateReading(
                    "fontFamily",
                    event.target.value as Preferences["reading"]["fontFamily"],
                  )
                }
              >
                {FONT_FAMILIES.map((font) => (
                  <option key={font.value} value={font.value}>
                    {font.label} — {font.description}
                  </option>
                ))}
              </select>
            </div>

            {/* Font size */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="reader-font-size"
                  className="text-sm font-medium text-[#092F2C]"
                >
                  Font size
                </label>

                <span className="text-xs font-semibold text-[#0B7A63]">
                  {Math.round(FONT_SCALES[prefs.reading.fontSizeIndex] * 100)}%
                </span>
              </div>

              <input
                id="reader-font-size"
                type="range"
                min={0}
                max={FONT_SCALES.length - 1}
                step={1}
                value={prefs.reading.fontSizeIndex}
                onChange={(event) =>
                  updateReading("fontSizeIndex", Number(event.target.value))
                }
                className="w-full cursor-pointer accent-[#0B7A63]"
              />

              <div className="mt-1 flex justify-between text-xs text-[#6A7F7B]">
                <span>Smaller</span>
                <span>Larger</span>
              </div>
            </div>
          </section>

          {/* Appearance */}
          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-2">
              <Settings2 size={18} className="text-[#0B7A63]" aria-hidden />

              <h3 className="m-0 text-sm font-semibold text-[#092F2C]">
                Appearance
              </h3>
            </div>

            <p className="mb-3 text-sm text-[#6A7F7B]">
              Choose a reading theme.
            </p>

            <div className="grid grid-cols-2 gap-3">
              {THEMES.map((theme) => {
                const selected = prefs.reading.theme === theme.value;

                return (
                  <button
                    key={theme.value}
                    type="button"
                    onClick={() =>
                      updateReading(
                        "theme",
                        theme.value as Preferences["reading"]["theme"],
                      )
                    }
                    aria-pressed={selected}
                    className={`relative flex items-center gap-3 rounded-xl border-2 p-3 text-left transition ${
                      selected
                        ? "border-[#0B7A63] bg-[#E3F3EF]"
                        : "border-[#DBE9E5] bg-white hover:border-[#9CC8BC]"
                    }`}
                  >
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        backgroundColor: theme.background,
                        borderColor: theme.border,
                        color: theme.text,
                      }}
                    >
                      Aa
                    </span>

                    <span className="text-sm font-medium text-[#092F2C]">
                      {theme.label}
                    </span>

                    {selected && (
                      <Check
                        size={15}
                        className="absolute right-2 top-2 text-[#0B7A63]"
                        aria-hidden
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Reading layout */}
          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-2">
              <AlignLeft size={18} className="text-[#0B7A63]" aria-hidden />

              <h3 className="m-0 text-sm font-semibold text-[#092F2C]">
                Reading layout
              </h3>
            </div>

            {/* Line spacing */}
            <div className="mb-5">
              <label
                htmlFor="reader-line-spacing"
                className="mb-2 block text-sm font-medium text-[#092F2C]"
              >
                Line spacing
              </label>

              <select
                id="reader-line-spacing"
                className={selectClass}
                value={prefs.reading.lineSpacing}
                onChange={(event) =>
                  updateReading(
                    "lineSpacing",
                    event.target.value as Preferences["reading"]["lineSpacing"],
                  )
                }
              >
                {LINE_SPACINGS.map((spacing) => (
                  <option key={spacing.value} value={spacing.value}>
                    {spacing.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Layout width */}
            <div>
              <span className="mb-2 block text-sm font-medium text-[#092F2C]">
                Page width
              </span>

              <div className="grid grid-cols-2 gap-2">
                {(["focused", "wide"] as const).map((layout) => {
                  const selected = prefs.reading.layout === layout;

                  return (
                    <button
                      key={layout}
                      type="button"
                      onClick={() => updateReading("layout", layout)}
                      aria-pressed={selected}
                      className={`rounded-xl border px-3 py-3 text-sm font-medium capitalize transition ${
                        selected
                          ? "border-[#0B7A63] bg-[#E3F3EF] text-[#0F5A50]"
                          : "border-[#DBE9E5] bg-white text-[#6A7F7B] hover:border-[#9CC8BC]"
                      }`}
                    >
                      {layout}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Accessibility */}
          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-2">
              <Accessibility size={18} className="text-[#0B7A63]" aria-hidden />

              <h3 className="m-0 text-sm font-semibold text-[#092F2C]">
                Accessibility
              </h3>
            </div>

            {/* Accessibility text size */}
            <div className="mb-5">
              <label
                htmlFor="reader-accessibility-size"
                className="mb-2 block text-sm font-medium text-[#092F2C]"
              >
                Accessibility text size
              </label>

              <select
                id="reader-accessibility-size"
                className={selectClass}
                value={prefs.accessibility.textSize}
                onChange={(event) =>
                  updateAccessibility(
                    "textSize",
                    event.target
                      .value as Preferences["accessibility"]["textSize"],
                  )
                }
              >
                {TEXT_SIZES.map((size) => (
                  <option key={size.value} value={size.value}>
                    {size.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Accessibility toggles */}
            <div className="space-y-4">
              <label className="flex cursor-pointer items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-medium text-[#092F2C]">
                    High contrast
                  </span>

                  <span className="mt-0.5 block text-xs text-[#6A7F7B]">
                    Increase text contrast for readability.
                  </span>
                </span>

                <input
                  type="checkbox"
                  checked={prefs.accessibility.highContrast}
                  onChange={(event) =>
                    updateAccessibility("highContrast", event.target.checked)
                  }
                  className="mt-1 h-4 w-4 accent-[#0B7A63]"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-medium text-[#092F2C]">
                    Letter spacing
                  </span>

                  <span className="mt-0.5 block text-xs text-[#6A7F7B]">
                    Add more space between characters.
                  </span>
                </span>

                <input
                  type="checkbox"
                  checked={prefs.accessibility.letterSpacing}
                  onChange={(event) =>
                    updateAccessibility("letterSpacing", event.target.checked)
                  }
                  className="mt-1 h-4 w-4 accent-[#0B7A63]"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-medium text-[#092F2C]">
                    Reduce motion
                  </span>

                  <span className="mt-0.5 block text-xs text-[#6A7F7B]">
                    Reduce animated transitions and scrolling effects.
                  </span>
                </span>

                <input
                  type="checkbox"
                  checked={prefs.accessibility.reduceMotion}
                  onChange={(event) =>
                    updateAccessibility("reduceMotion", event.target.checked)
                  }
                  className="mt-1 h-4 w-4 accent-[#0B7A63]"
                />
              </label>
            </div>
          </section>
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-start gap-3 border-t border-[#DBE9E5] bg-white px-5 py-4">
          <button
            type="button"
            onClick={applyAndClose}
            className="rounded-lg bg-[#0B7A63] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#096653]"
          >
            Done
          </button>

          <button
            type="button"
            onClick={resetReadingSettings}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#6A7F7B] transition hover:bg-[#F3FBF9] hover:text-[#092F2C]"
          >
            <RotateCcw size={15} aria-hidden />
            Reset settings
          </button>
        </footer>
      </aside>
    </div>
  );
}
