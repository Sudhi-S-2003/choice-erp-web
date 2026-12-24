// The first Tab stop of every screen: "Skip to main content", hidden until it has keyboard focus. Enter moves focus to the
// screen's content (`<main id="main" tabIndex={-1}>` in layouts/DesktopFrame.tsx and layouts/Layouts.tsx), past the top bar and
// the menus, without changing the address.
export function SkipLink() {
  return (
    <a
      href="#main"
      onClick={(e) => {
        const main = document.getElementById('main');
        if (!main) return;
        e.preventDefault();
        main.focus({ preventScroll: true });
        main.scrollIntoView({ block: 'start' });
      }}
      className="sr-only rounded-xl bg-brand-700 px-4 py-3 text-sm font-semibold text-white shadow-lift focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-brand-700 no-print"
    >
      Skip to main content
    </a>
  );
}
