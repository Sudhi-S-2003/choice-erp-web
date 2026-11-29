// Tags on the readers' side (contract section 12): the chips on a card and at the top of a guide (each opens the list filtered
// by it, `?tag=`), the guides list's tag filter (searched on the server, several at once, as chips, in the address) and the
// tag suggestions under the search box while typing (the same settled text as the search: one request per term).
import { Tag, X } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { SLUG_RULE } from '../../domain/guides';
import { TAG_FILTER_MAX, type ApiTag } from '../../api/blogs';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { useTagSearch } from '../../hooks/useGuides';

/** The tag slugs in the address (`?tag=a,b`, or `?tag=a&tag=b`): real slugs only, at most 5, each once. */
export function tagsParam(p: URLSearchParams): string[] {
  const all = p.getAll('tag').flatMap((v) => v.split(','));
  return [...new Set(all.map((s) => s.trim().toLowerCase()).filter((s) => s && s.length <= 60 && SLUG_RULE.test(s)))].slice(0, TAG_FILTER_MAX);
}

/** The params with these tags (one comma-separated `tag`, left out when none). */
export function withTags(p: URLSearchParams, tags: readonly string[]): URLSearchParams {
  const q = new URLSearchParams(p);
  q.delete('tag');
  const clean = [...new Set(tags)].slice(0, TAG_FILTER_MAX);
  if (clean.length) q.set('tag', clean.join(','));
  return q;
}

/** A tag's words when only its slug is known: "tally-sync" → "tally sync". */
export const slugWords = (slug: string) => slug.replace(/-/g, ' ');

const CHIP = 'inline-flex min-h-[28px] items-center gap-1 rounded-full bg-violet-50 px-2.5 text-xs font-medium text-violet-800 ring-1 ring-inset ring-violet-200 [@media(pointer:coarse)]:min-h-[40px]';

/** A guide's tags as links to the list filtered by each. */
export const TagChips = memo(function TagChips({ tags }: { tags: readonly { slug: string; name: string }[] | null | undefined }) {
  if (!tags?.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
      {tags.map((t) => (
        <li key={t.slug}>
          <Link to={`/blogs?tag=${encodeURIComponent(t.slug)}`} className={`${CHIP} hover:bg-violet-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500`}>
            <Tag className="h-3 w-3" aria-hidden="true" /> {t.name}
          </Link>
        </li>
      ))}
    </ul>
  );
});

/** The tags chosen as filters, each with its remove button. */
export function TagFilterChips({ tags, names, onRemove }: { tags: readonly string[]; names: ReadonlyMap<string, string>; onRemove: (slug: string) => void }) {
  if (!tags.length) return null;
  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label="Tags filtering the list">
      {tags.map((s) => (
        <li key={s} className={CHIP}>
          <Tag className="h-3 w-3" aria-hidden="true" /> {names.get(s) ?? slugWords(s)}
          <button type="button" onClick={() => onRemove(s)} aria-label={`Stop filtering by ${names.get(s) ?? slugWords(s)}`} className="-mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9">
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Add a tag to the filter: searched on the server (2+ letters), the ones chosen left out. */
export function TagFilterPicker({ id, chosen, onAdd, disabled }: { id: string; chosen: readonly string[]; onAdd: (tag: ApiTag) => void; disabled?: boolean }) {
  const [text, setText] = useState('');
  const search = useTagSearch(text, !disabled);
  const items = search.data?.items;
  const options = useMemo<SelectOption[]>(() => (items ?? []).filter((t) => !chosen.includes(t.slug)).map((t) => ({ value: t.slug, label: t.name })), [items, chosen]);
  return (
    <SearchSelect
      id={id}
      value=""
      onChange={(slug) => {
        const t = items?.find((x) => x.slug === slug);
        if (t) onAdd(t);
      }}
      options={options}
      onSearch={setText}
      loading={search.isFetching}
      search
      placeholder={chosen.length >= TAG_FILTER_MAX ? `At most ${TAG_FILTER_MAX} tags` : 'Add a tag'}
      searchPlaceholder="Type 2 letters or more"
      more={search.data?.nextCursor ? 'More tags match: type to narrow' : undefined}
      disabled={disabled || chosen.length >= TAG_FILTER_MAX}
      className="sm:w-56"
    />
  );
}

/** Tags matching the search words, under the search box: a click (or Enter on one) adds it to the filter. */
export function TagSuggestions({ words, chosen, onAdd }: { words: string; chosen: readonly string[]; onAdd: (tag: ApiTag) => void }) {
  const ready = words.trim().length >= 2 && chosen.length < TAG_FILTER_MAX;
  const search = useTagSearch(words, ready);
  const shown = useMemo(() => (ready ? (search.data?.items ?? []).filter((t) => !chosen.includes(t.slug)).slice(0, 6) : []), [ready, search.data, chosen]);
  if (!shown.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600" role="group" aria-label="Matching tags">
      <span>Tags:</span>
      {shown.map((t) => (
        <button key={t.slug} type="button" onClick={() => onAdd(t)} className={`${CHIP} hover:bg-violet-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500`}>
          <Tag className="h-3 w-3" aria-hidden="true" /> {t.name}
          <span className="sr-only">: filter by this tag</span>
        </button>
      ))}
    </div>
  );
}
