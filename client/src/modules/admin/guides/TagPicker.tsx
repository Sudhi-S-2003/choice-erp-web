// The editor's tags (contract section 12): active tags searched on the service (GET /blogs/manage/tags?active=true&q=, one page
// of 20 per term), shown as chips, at most 10 on a guide; when nothing matches what was typed, "Create tag 'x'" makes it
// (POST /blogs/manage/tags, the same permission) and adds it.
import { Tag } from 'lucide-react';
import { useCallback, useMemo, useState, type Dispatch } from 'react';
import { guideRefusal, TAG_NAME, TAGS_PER_GUIDE, tagName } from '../../../api/blogs';
import { SearchSelect, type SelectOption } from '../../../components/SearchSelect';
import { useManagedTagSearch, useTagActions } from '../../../hooks/useGuides';
import { toast } from '../../../store/toast';
import { Chip, ChipList } from './AudiencePicker';
import type { EditorAction, GuideTag } from './editorModel';

const CREATE = '__create__';

/** The choices for what was typed: the matching tags not on the guide yet, then "Create tag" when no tag has that exact name. */
export function tagOptions(found: readonly GuideTag[], chosen: readonly GuideTag[], typed: string): SelectOption[] {
  const have = new Set(chosen.map((t) => t.id));
  const options: SelectOption[] = found.filter((t) => !have.has(t.id)).map((t) => ({ value: t.id, label: t.name }));
  const name = tagName(typed);
  const exact = found.some((t) => t.name.toLowerCase() === name.toLowerCase());
  if (name.length >= TAG_NAME.min && name.length <= TAG_NAME.max && !exact) options.push({ value: CREATE, label: `Create tag '${name}'`, hint: 'A new tag, for this and other posts' });
  return options;
}

export function TagPicker({ id, tags, dispatch }: { id: string; tags: readonly GuideTag[]; dispatch: Dispatch<EditorAction> }) {
  const [text, setText] = useState('');
  const full = tags.length >= TAGS_PER_GUIDE;
  const search = useManagedTagSearch(text, !full);
  const found = useMemo<GuideTag[]>(() => (search.data?.items ?? []).map((t) => ({ id: t.id, name: t.name, slug: t.slug })), [search.data]);
  const options = useMemo(() => tagOptions(found, tags, text), [found, tags, text]);
  const actions = useTagActions();
  const [creating, setCreating] = useState(false);
  const remove = useCallback((tagId: string) => dispatch({ type: 'removeTag', id: tagId }), [dispatch]);
  const pick = async (value: string) => {
    if (value !== CREATE) {
      const t = found.find((x) => x.id === value);
      if (t) dispatch({ type: 'addTag', tag: t });
      return;
    }
    setCreating(true);
    try {
      const t = await actions.create(text);
      dispatch({ type: 'addTag', tag: { id: t.id, name: t.name, slug: t.slug } });
      toast.success(`Tag ${t.name} made.`);
    } catch (e) {
      toast.error(guideRefusal(e) ?? (e as Error), { prefix: 'Tag not made' });
    } finally {
      setCreating(false);
    }
  };
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="label">
        Tags ({tags.length} of {TAGS_PER_GUIDE})
      </label>
      <SearchSelect
        id={id}
        value=""
        onChange={(v) => void pick(v)}
        options={options}
        onSearch={setText}
        loading={search.isFetching || creating}
        search
        placeholder={full ? `At most ${TAGS_PER_GUIDE} tags on a post` : 'Add a tag'}
        searchPlaceholder="Type a tag (2 letters or more)"
        disabled={full}
        busy={creating}
      />
      {tags.length > 0 ? (
        <ChipList label="Tags on this post" items={tags} render={(t) => <Chip key={t.id} id={t.id} label={t.name} onRemove={remove} />} />
      ) : (
        <p className="inline-flex items-center gap-1 text-xs text-slate-500">
          <Tag className="h-3 w-3" aria-hidden="true" /> No tags. Tags help readers find the post; they are shared by every post.
        </p>
      )}
    </div>
  );
}
