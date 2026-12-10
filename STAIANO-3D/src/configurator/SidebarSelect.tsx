"use client";
import { useEffect, useId, useRef, useState } from "react";
import { CaretDown, Check } from "@phosphor-icons/react";

/** Chiave type-ahead: minuscole, accenti rimossi. */
function chiaveLabel(label: string): string {
  return label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Dropdown custom per la sidebar (piano/scenario attivo): trigger con la
 * voce corrente e lista ancorata sotto, sullo stesso pattern di ComuneField.
 * Il focus resta sul trigger: frecce, Home/End e type-ahead spostano
 * l'evidenziazione (aria-activedescendant), Invio la conferma,
 * Escape/Tab chiudono senza cambiare selezione.
 */
export function SidebarSelect({
  ariaLabel,
  value,
  options,
  onChange,
}: {
  ariaLabel: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // useId contiene ":" (inutili negli id interrogabili): rimossi.
  const listId = useId().replace(/:/g, "");
  const typeAhead = useRef<{
    buffer: string;
    timer: ReturnType<typeof setTimeout> | undefined;
  }>({ buffer: "", timer: undefined });
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const current = options[selectedIndex] ?? options[0];

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (
        wrapper.current &&
        !wrapper.current.contains(event.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  useEffect(
    () => () => {
      if (typeAhead.current.timer) clearTimeout(typeAhead.current.timer);
    },
    [],
  );

  useEffect(() => {
    if (open)
      optionRefs.current[highlighted]?.scrollIntoView({ block: "nearest" });
  }, [open, highlighted]);

  const toggle = () => {
    if (!open) setHighlighted(selectedIndex);
    setOpen((value) => !value);
  };
  const select = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    trigger.current?.focus();
  };
  // Type-ahead come nel <select> nativo: buffer con reset a 500 ms,
  // ricerca dalla voce successiva a quella evidenziata, con wrap.
  const vaiConTypeAhead = (char: string) => {
    if (typeAhead.current.timer) clearTimeout(typeAhead.current.timer);
    typeAhead.current.buffer += chiaveLabel(char);
    typeAhead.current.timer = setTimeout(() => {
      typeAhead.current.buffer = "";
    }, 500);
    const buffer = typeAhead.current.buffer;
    // Buffer tutto uguale («pp»): come nel select nativo si cerca per
    // singolo carattere, ciclante tra le voci con la stessa iniziale.
    const termine =
      buffer.length > 1 && [...buffer].every((c) => c === buffer.charAt(0))
        ? buffer.charAt(0)
        : buffer;
    const base = open ? highlighted : selectedIndex;
    for (let step = 1; step <= options.length; step++) {
      const index = (base + step) % options.length;
      if (chiaveLabel(options[index]?.label ?? "").startsWith(termine)) {
        setHighlighted(index);
        setOpen(true);
        return;
      }
    }
  };

  return (
    <div className="sidebar-select" ref={wrapper}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className="sidebar-select-trigger"
        aria-label={current ? `${ariaLabel}: ${current.label}` : ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={
          open ? `${listId}-option-${highlighted}` : undefined
        }
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) {
              setHighlighted(selectedIndex);
              setOpen(true);
            } else {
              const delta = event.key === "ArrowDown" ? 1 : -1;
              setHighlighted((index) =>
                Math.min(
                  Math.max(index + delta, 0),
                  Math.max(0, options.length - 1),
                ),
              );
            }
          } else if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            setHighlighted(
              event.key === "Home" ? 0 : Math.max(0, options.length - 1),
            );
            setOpen(true);
          } else if (event.key === "Enter" || event.key === " ") {
            if (open) {
              event.preventDefault();
              select(highlighted);
            }
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            setOpen(false);
          } else if (event.key === "Tab" && open) {
            setOpen(false);
          } else if (
            event.key.length === 1 &&
            event.key !== " " &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            vaiConTypeAhead(event.key);
          }
        }}
      >
        <span className="sidebar-select-value">{current?.label}</span>
        <CaretDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="sidebar-select-list"
          role="listbox"
          id={listId}
          aria-label={ariaLabel}
        >
          {options.map((option, index) => (
            <button
              key={option.value}
              ref={(element) => {
                optionRefs.current[index] = element;
              }}
              type="button"
              role="option"
              id={`${listId}-option-${index}`}
              aria-selected={index === selectedIndex}
              tabIndex={-1}
              className={`sidebar-select-option${index === highlighted ? " attivo" : ""}`}
              onClick={() => select(index)}
              onMouseEnter={() => setHighlighted(index)}
            >
              <span className="sidebar-select-check" aria-hidden="true">
                {index === selectedIndex && <Check size={14} weight="bold" />}
              </span>
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
