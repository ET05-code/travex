"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import {
  getExampleNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/mobile";
import examples from "libphonenumber-js/examples.mobile.json";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  PINNED_COUNTRIES,
  getCountryOptions,
  type CountryOption,
} from "@/lib/countries";
import { cn } from "@/lib/utils";

export interface PhoneValue {
  country: CountryCode;
  /** National number exactly as typed (digits and light formatting only). */
  national: string;
}

interface PhoneInputProps {
  id: string;
  value: PhoneValue;
  onChange: (value: PhoneValue) => void;
  invalid?: boolean;
  disabled?: boolean;
  "aria-describedby"?: string;
}

export function PhoneInput({
  id,
  value,
  onChange,
  invalid = false,
  disabled = false,
  "aria-describedby": describedBy,
}: PhoneInputProps) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pickedRef = useRef(false);

  const countries = useMemo(() => getCountryOptions(), []);
  const selected = countries.find((country) => country.code === value.country);

  const suggested = useMemo(
    () =>
      countries.filter((country) => PINNED_COUNTRIES.includes(country.code)),
    [countries],
  );
  const others = useMemo(
    () =>
      countries.filter((country) => !PINNED_COUNTRIES.includes(country.code)),
    [countries],
  );

  const placeholder =
    getExampleNumber(value.country, examples)?.formatNational() ??
    "Phone number";

  function handleNationalChange(event: ChangeEvent<HTMLInputElement>): void {
    const cleaned = event.target.value.replace(/[^\d\s\-()+]/g, "");

    // A pasted international number ("+237 6 71 23 45 67") selects the
    // matching country and keeps only the national part.
    if (cleaned.trimStart().startsWith("+")) {
      const parsed = parsePhoneNumberFromString(cleaned);
      if (parsed?.country) {
        onChange({ country: parsed.country, national: parsed.nationalNumber });
        return;
      }
    }

    onChange({ country: value.country, national: cleaned.replace(/\+/g, "") });
  }

  function renderCountry(country: CountryOption) {
    return (
      <CommandItem
        key={country.code}
        value={`${country.name} ${country.dialCode} ${country.code}`}
        onSelect={() => {
          pickedRef.current = true;
          onChange({ country: country.code, national: value.national });
          setOpen(false);
        }}
      >
        <span aria-hidden="true" className="text-base leading-none">
          {country.flag}
        </span>
        <span className="flex-1 truncate">{country.name}</span>
        <span className="tabular-nums text-muted-foreground">
          {country.dialCode}
        </span>
        <Check
          aria-hidden="true"
          className={cn(
            "size-4 text-primary",
            country.code === value.country ? "opacity-100" : "opacity-0",
          )}
        />
      </CommandItem>
    );
  }

  return (
    <div
      className={cn(
        "flex h-10 w-full items-stretch rounded-md border bg-background/40 transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
        invalid ? "border-destructive" : "border-input",
        disabled && "opacity-50",
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            // eslint-disable-next-line jsx-a11y/role-has-required-aria-props -- Radix PopoverTrigger injects aria-controls at runtime
            role="combobox"
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-label={`Country calling code, ${selected?.name ?? "none"} selected`}
            disabled={disabled}
            className="flex shrink-0 items-center gap-1.5 rounded-l-md border-r border-input px-3 text-sm outline-none transition-colors hover:bg-accent/50 focus-visible:bg-accent/50"
          >
            <span aria-hidden="true" className="text-base leading-none">
              {selected?.flag ?? "🌐"}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {selected?.dialCode ?? "+"}
            </span>
            <ChevronsUpDown
              aria-hidden="true"
              className="size-3.5 opacity-50"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(22rem,calc(100vw-2rem))] p-0"
          onCloseAutoFocus={(event) => {
            if (pickedRef.current) {
              event.preventDefault();
              inputRef.current?.focus();
              pickedRef.current = false;
            }
          }}
        >
          <Command>
            <CommandInput placeholder="Search country or code…" />
            <CommandList>
              <CommandEmpty>No country found.</CommandEmpty>
              <CommandGroup heading="Suggested">
                {suggested.map(renderCountry)}
              </CommandGroup>
              <CommandGroup heading="All countries">
                {others.map(renderCountry)}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <input
        ref={inputRef}
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        value={value.national}
        onChange={handleNationalChange}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className="min-w-0 flex-1 rounded-r-md bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
      />
    </div>
  );
}
