// Small pieces the blog screens share (the readers' list and page, the manage list and the editor): the category, "New"
// and visibility badges, the "not available yet" and "sign in to read" panels, and the post's address helpers.
import { ArrowLeft, BookOpen, Globe, Lock, LogIn, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { kindLabel, VISIBILITY_LABEL, type GuideVisibility } from '../../api/blogs';
import { withReturnTo } from '../../auth/returnTo';
import { Badge, EmptyState, type Tone } from '../../components/ui';

export const guidePath = (slug: string) => `/blogs/${encodeURIComponent(slug)}`;
export const editorPath = (id: string) => `/admin/blogs/${encodeURIComponent(id)}`;

/** The post's category (`kind`, section 18): "Daily update", "News"…; General when an older server sends none. */
export function KindBadge({ kind }: { kind: string | null | undefined }) {
  return <Badge tone="violet">{kindLabel(kind)}</Badge>;
}

/** Published since the reader's previous visit to the list (lib/lastVisit.ts). */
export function NewBadge() {
  return <Badge tone="emerald">New</Badge>;
}

const VISIBILITY_LOOK: Record<GuideVisibility, { tone: Tone; Icon: typeof Globe }> = {
  STAFF: { tone: 'slate', Icon: Lock },
  PUBLIC: { tone: 'teal', Icon: Globe },
  RESTRICTED: { tone: 'amber', Icon: UsersRound },
};

/** Who reads it: "Public", "Signed-in staff", "Chosen readers"; a value this app does not know shows as written. */
export function VisibilityBadge({ visibility }: { visibility: string | null | undefined }) {
  if (!visibility) return null;
  const look = VISIBILITY_LOOK[visibility as GuideVisibility];
  if (!look) return <Badge>{visibility}</Badge>;
  return (
    <Badge tone={look.tone}>
      <look.Icon className="h-3 w-3" aria-hidden="true" /> {VISIBILITY_LABEL[visibility as GuideVisibility]}
    </Badge>
  );
}

const linkButton =
  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 [@media(pointer:coarse)]:min-h-[48px]';
export const PRIMARY_LINK = `${linkButton} bg-brand-600 text-white hover:bg-brand-700`;
export const SECONDARY_LINK = `${linkButton} bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50`;

/** "Back to the posts" above a blog manage page (the tags, the searches, the editor while it loads): one look and one wording. */
export function BackToPosts() {
  return (
    <Link to="/admin/blogs" className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the posts
    </Link>
  );
}

/** support-service is not released yet (or its route is missing): a 404 from the gateway. */
export function GuidesUnavailable() {
  return <EmptyState icon={BookOpen} title="The blog is not available yet" description="The blog has not been switched on for this app yet. Try again later." />;
}

/** Signed out, a guide that is not public (or no such guide: the service never says which). Sign-in brings the person back here. */
export function SignInToRead({ path }: { path: string }) {
  return (
    <EmptyState
      icon={Lock}
      title="Sign in to read this post"
      description="This post is for signed-in staff, or the address is not right. Sign in, and you come back to this page."
      action={
        <Link to={withReturnTo('/sign-in', path)} className={PRIMARY_LINK}>
          <LogIn className="h-4 w-4" aria-hidden="true" /> Sign in
        </Link>
      }
    />
  );
}
