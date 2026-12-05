import { useId, useRef, useState, type AriaAttributes, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { foldForSearch } from '@/utils/search-text';
import styles from './AddYourStationModal.module.css';

type FieldProps = Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby'> & {
  'aria-label': string;
  'data-station-field': string;
};

interface StationFieldProps {
  field: FieldProps;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  container: HTMLElement | null;
}

interface StationChoice {
  name: string;
  title: string;
  flag?: string;
  code?: string;
}

function Disclosure({ expanded }: { expanded: boolean }) {
  return <span className={styles.disclosure} data-expanded={expanded} aria-hidden="true">
    <picture>
      <source media="(min-width: 640px)" srcSet="/icons/station-disclosure.svg" />
      <img src="/icons/station-disclosure-mobile.svg" alt="" />
    </picture>
  </span>;
}

export function StationChoiceField({
  field, value, onChange, disabled, container, choices, searchLabel, emptyLabel, clearLabel,
}: StationFieldProps & {
  choices: StationChoice[];
  searchLabel: string;
  emptyLabel: string;
  clearLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const expanded = open && !disabled;
  const selected = choices.find(choice => choice.name === value);
  const label = field['aria-label'];

  function commit(value: string) {
    onChange(value);
    setOpen(false);
  }

  return <Popover open={expanded} onOpenChange={setOpen}>
    <PopoverTrigger {...field} aria-label={selected ? `${label}, ${selected.title}` : label} type="button" className={cn(styles.control, styles.choiceTrigger)}
      data-placeholder={!selected} disabled={disabled}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setOpen(true);
        }
      }}>
      {selected?.flag && <img className={styles.flag} src={selected.flag} alt="" width={24} height={18} />}
      <span className={styles.choiceText}>{selected?.title ?? label}</span>
      <Disclosure expanded={expanded} />
    </PopoverTrigger>
    <PopoverContent className={styles.options} container={container} align="start" sideOffset={6} collisionPadding={14}
      aria-label={label}>
      <Command className={styles.command} label={searchLabel}
        filter={(name, query, keywords) => {
          const term = foldForSearch(query.trim());
          return [name, ...(keywords ?? [])].some(keyword => foldForSearch(keyword).includes(term)) ? 1 : 0;
        }}>
        <CommandInput className={styles.optionSearch} aria-label={searchLabel} placeholder={searchLabel} autoComplete="off" />
        <CommandList className={styles.optionList} label={label}>
          <CommandEmpty className={styles.emptyOptions}>{emptyLabel}</CommandEmpty>
          {value && <CommandItem className={styles.option} value="__clear__" keywords={[clearLabel]} onSelect={() => commit('')}>
            {clearLabel}
          </CommandItem>}
          {choices.map(choice => (
            <CommandItem key={choice.name} className={styles.option} value={choice.name}
              keywords={[choice.title, choice.code ?? '']} onSelect={() => commit(choice.name)}
              data-current={choice.name === value ? '' : undefined}>
              {choice.flag && <img className={styles.flag} src={choice.flag} alt="" width={24} height={18} loading="lazy" />}
              <span className={styles.optionLabel}>{choice.title}</span>
              {choice.name === value && <Check size={16} aria-hidden="true" />}
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}

export function StationCityField({
  field, value, onChange, disabled, container, cities, suggestionLabel, placeholder,
}: StationFieldProps & { cities: readonly string[]; suggestionLabel: string; placeholder: string }) {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const term = foldForSearch(value.trim());
  const matches = cities.filter(city => foldForSearch(city).includes(term)).slice(0, 8);
  const expanded = !disabled && showSuggestions && matches.length > 0;
  const active = matches[activeIndex];

  function setOpen(open: boolean) {
    setShowSuggestions(open);
    setActiveIndex(-1);
  }

  function commit(city: string) {
    onChange(city);
    inputRef.current?.focus();
    setOpen(false);
  }

  function handleKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (matches.length && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const next = !expanded || !active
        ? (direction === 1 ? 0 : matches.length - 1)
        : Math.min(Math.max(activeIndex + direction, 0), matches.length - 1);
      setShowSuggestions(true);
      setActiveIndex(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView?.({ block: 'nearest' });
    } else if (expanded && event.key === 'Enter') {
      event.preventDefault();
      if (active) commit(active);
      else setOpen(false);
    }
  }

  return <Popover open={expanded} onOpenChange={setOpen}>
    <PopoverAnchor asChild>
      <div className={styles.cityAnchor} ref={anchorRef}>
        <Input {...field} className={cn(styles.control, matches.length > 0 && styles.hasDisclosure)}
          ref={inputRef} role="combobox" name="state" value={value}
          placeholder={placeholder} maxLength={120} autoComplete="address-level2" disabled={disabled}
          aria-expanded={expanded} aria-autocomplete="list" aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded && active ? `${listId}-${activeIndex}` : undefined}
          onChange={event => { onChange(event.target.value); setOpen(true); }}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKeys} />
        {matches.length > 0 && (
          <button type="button" className={styles.cityDisclosure} aria-label={suggestionLabel} tabIndex={-1}
            aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
            disabled={disabled}
            onMouseDown={event => event.preventDefault()}
            onClick={() => { inputRef.current?.focus(); setOpen(!expanded); }}>
            <Disclosure expanded={expanded} />
          </button>
        )}
      </div>
    </PopoverAnchor>
    <PopoverContent container={container} className={styles.options} align="start" sideOffset={6} collisionPadding={14}
      role="presentation" onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
      onInteractOutside={event => {
        if (event.target instanceof Node && anchorRef.current?.contains(event.target)) event.preventDefault();
      }}>
      <div id={listId} role="listbox" aria-label={suggestionLabel} className={styles.optionList}>
        {matches.map((city, index) => (
          <div role="option" aria-selected={index === activeIndex} id={`${listId}-${index}`} key={city}
            className={styles.option} onMouseDown={event => event.preventDefault()} onClick={() => commit(city)}>
            <span className={styles.optionLabel}>{city}</span>
          </div>
        ))}
      </div>
    </PopoverContent>
  </Popover>;
}
