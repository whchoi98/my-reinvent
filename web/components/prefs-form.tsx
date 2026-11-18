"use client";

import { useId, useMemo, useState } from "react";

import { type Counted, byCount } from "@/lib/data";
import { POSITIONS, type Position, type Prefs } from "@/lib/recommend";
import type { Lang } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, Option } from "@/lib/types";
import { usePrefs } from "@/lib/use-stored";

const POSITION_NAME: Record<Position, (t: Text) => string> = {
  exec: (t) => t.posExec, manager: (t) => t.posManager, practitioner: (t) => t.posPractitioner, beginner: (t) => t.posBeginner,
};

function Select({ id, name, value, options, any, onChange }: {
  id: string; name: string; value: string; options: Option[]; any: string; onChange: (value: string) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{name}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{any}</option>
        {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </div>
  );
}

/** Chips in the order of how many sessions carry them. Past `limit` they fold away, except the chosen ones. */
function Chips({ id, name, options, chosen, limit, t, onToggle }: {
  id: string; name: string; options: Counted[]; chosen: string[]; limit: number; t: Text; onToggle: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = open ? options : options.filter((option, i) => i < limit || chosen.includes(option.id));
  return (
    <div className="field">
      <span className="label" id={id}>{name}</span>
      <div className="chips" role="group" aria-labelledby={id}>
        {shown.map((option) => (
          <button key={option.id} type="button" className="chip" aria-pressed={chosen.includes(option.id)} onClick={() => onToggle(option.id)}>
            {option.label}
          </button>
        ))}
        {options.length > limit && (
          <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t.less : t.more}
          </button>
        )}
      </div>
    </div>
  );
}

const toggled = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

/** Position, role, industry, topics and interests, kept in this browser. Facets without options are left out. */
export function PrefsForm({ index, lang }: { index: IndexFile; lang: Lang }) {
  const t = text(lang);
  const id = useId();
  const [prefs, setPrefs] = usePrefs();
  const set = (patch: Partial<Prefs>) => setPrefs({ ...prefs, ...patch });
  const { facets, sessions } = index;
  const topics = useMemo(() => byCount(sessions, facets.topic, "topic"), [sessions, facets.topic]);
  const interests = useMemo(() => byCount(sessions, facets.interest, "interest"), [sessions, facets.interest]);
  const positions = POSITIONS.map((position) => ({ id: position, label: POSITION_NAME[position](t) }));

  return (
    <div className="pick-form">
      <Select id={`${id}-position`} name={t.position} value={prefs.position} options={positions} any={t.any}
        onChange={(value) => set({ position: value as Position | "" })} />
      {facets.role.length > 0 && (
        <Select id={`${id}-role`} name={t.role} value={prefs.role} options={facets.role} any={t.any}
          onChange={(value) => set({ role: value })} />
      )}
      {facets.industry.length > 0 && (
        <Select id={`${id}-industry`} name={t.industry} value={prefs.industry} options={facets.industry} any={t.any}
          onChange={(value) => set({ industry: value })} />
      )}
      {topics.length > 0 && (
        <Chips id={`${id}-topics`} name={t.topics} options={topics} chosen={prefs.topics} limit={8} t={t}
          onToggle={(value) => set({ topics: toggled(prefs.topics, value) })} />
      )}
      {interests.length > 0 && (
        <Chips id={`${id}-interests`} name={t.interestsMore} options={interests} chosen={prefs.interests} limit={10} t={t}
          onToggle={(value) => set({ interests: toggled(prefs.interests, value) })} />
      )}
      <p className="hint">{t.pickHint}</p>
    </div>
  );
}
