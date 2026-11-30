import { useEffect, useId, useRef, useState } from "react";
import { MapPin, Search, Check, LoaderCircle, X } from "lucide-react";
import { placesReady } from "../../services/maps";
export default function LocationSearch({
  value,
  onChange,
  label,
  near,
  placeholder = "Search a place or address",
  minimal = false,
  leadingIcon: LeadingIcon = Search,
  disabled = false,
}) {
  const id = useId(),
    [query, setQuery] = useState(value?.label ?? ""),
    [items, setItems] = useState([]),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [active, setActive] = useState(-1);
  const session = useRef(null),
    generation = useRef(0),
    mounted = useRef(true),
    input = useRef(null),
    nearby = useRef(near);
  nearby.current = near;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);
  useEffect(() => {
    if (value) {
      setQuery(value.label);
      setItems([]);
      setOpen(false);
      setError("");
    }
  }, [value?.label, value?.latitude, value?.longitude]);
  async function search(text, version) {
    setBusy(true);
    setError("");
    try {
      const { AutocompleteSuggestion, AutocompleteSessionToken } =
        await placesReady();
      if (version !== generation.current || !mounted.current) return;
      if (!session.current)
        session.current = {
          token: new AutocompleteSessionToken(),
          created: Date.now(),
        };
      if (Date.now() - session.current.created > 150000)
        session.current = {
          token: new AutocompleteSessionToken(),
          created: Date.now(),
        };
      const bias = nearby.current;
      const { suggestions } =
        await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: text,
          sessionToken: session.current.token,
          region: "in",
          language: "en",
          ...(bias
            ? {
                locationBias: {
                  center: { lat: bias.latitude, lng: bias.longitude },
                  radius: 30000,
                },
              }
            : {}),
        });
      if (version !== generation.current || !mounted.current) return;
      const results = suggestions.filter((s) => s.placePrediction).slice(0, 5);
      setItems(results);
      setActive(-1);
      setOpen(true);
      if (!results.length)
        setError("No places found. Add an area or city, or choose a map pin.");
    } catch {
      if (version === generation.current && mounted.current) {
        setItems([]);
        setError(
          "Address search is unavailable. Check Maps billing/API access, or choose a pin.",
        );
      }
    } finally {
      if (version === generation.current && mounted.current) setBusy(false);
    }
  }
  useEffect(() => {
    const version = ++generation.current;
    setItems([]);
    setBusy(false);
    if (value || query.trim().length < 3) return;
    const timer = setTimeout(() => void search(query.trim(), version), 550);
    return () => clearTimeout(timer);
  }, [query, value]);
  async function select(item) {
    const version = ++generation.current;
    setBusy(true);
    setOpen(false);
    setError("");
    try {
      const place = item.placePrediction.toPlace();
      session.current = null;
      await place.fetchFields({ fields: ["formattedAddress", "location"] });
      if (version !== generation.current || !mounted.current) return;
      if (!place.location) throw new Error();
      const point = {
        label: (
          place.formattedAddress || item.placePrediction.text.toString()
        ).slice(0, 300),
        latitude: place.location.lat(),
        longitude: place.location.lng(),
      };
      setQuery(point.label);
      onChange(point);
    } catch {
      if (version === generation.current && mounted.current)
        setError("Could not load that location. Select a result again.");
    } finally {
      if (version === generation.current && mounted.current) setBusy(false);
    }
  }
  return (
    <div
      className="location-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="location-search-input">
        <LeadingIcon size={18} />
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && items.length > 0}
          aria-controls={id + "-results"}
          aria-activedescendant={active >= 0 ? id + "-" + active : undefined}
          aria-describedby={id + "-status"}
          autoComplete="off"
          placeholder={placeholder}
          value={query}
          maxLength={256}
          disabled={disabled || (busy && value != null)}
          onFocus={() => {
            if (items.length) setOpen(true);
          }}
          onChange={(e) => {
            generation.current++;
            setQuery(e.target.value);
            onChange(null);
            setOpen(true);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && items.length) {
              e.preventDefault();
              setOpen(true);
              setActive((i) => (i + 1) % items.length);
            }
            if (e.key === "ArrowUp" && items.length) {
              e.preventDefault();
              setActive((i) => (i - 1 + items.length) % items.length);
            }
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
            if (e.key === "Enter") {
              e.preventDefault();
              if (open && active >= 0 && items[active])
                void select(items[active]);
              else if (query.trim().length >= 3 && !value)
                void search(query.trim(), ++generation.current);
            }
          }}
        />
        {busy ? (
          <LoaderCircle className="spin" size={18} />
        ) : value && !minimal ? (
          <Check size={18} />
        ) : null}
        {query && !disabled && !minimal && (
          <button
            type="button"
            aria-label={"Clear " + label.toLowerCase()}
            onClick={() => {
              generation.current++;
              setQuery("");
              onChange(null);
              setItems([]);
              setError("");
              input.current?.focus();
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>
      {open && items.length > 0 && (
        <div
          className="location-results"
          id={id + "-results"}
          role="listbox"
          aria-label={label + " suggestions"}
        >
          {items.map((item, i) => (
            <button
              type="button"
              role="option"
              aria-selected={active === i}
              id={id + "-" + i}
              key={item.placePrediction.placeId}
              className={active === i ? "active" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void select(item)}
            >
              <MapPin size={19} />
              <span>
                <strong>
                  {item.placePrediction.mainText?.toString() ||
                    item.placePrediction.text.toString()}
                </strong>
                <small>{item.placePrediction.secondaryText?.toString()}</small>
              </span>
            </button>
          ))}
          <small className="places-attribution">Google Maps</small>
        </div>
      )}
      <small
        id={id + "-status"}
        role="status"
        className={error ? "location-search-error" : "location-search-hint"}
      >
        {error ||
          (!value && query
            ? "Select a matching address or choose a map pin."
            : value
              ? "Location selected"
              : "Type at least 3 characters to search.")}
      </small>
    </div>
  );
}
