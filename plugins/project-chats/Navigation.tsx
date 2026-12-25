import { useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  experimental_Icon as Icon,
  experimental_SidebarNavigationIcon as NavigationIcon,
  experimental_useSidebarNavigation as useNavigation,
  experimental_useSidebarNavigationSplit as useNavigationSplit,
  type ExperimentalSidebarNavigationItem as Item,
  type ExperimentalSidebarNavigationState as NavigationState,
} from "@get-bb/plugin-sdk/app";
import { usePortalScopeProps } from "./lib/portal-scope";
import "./navigation.css";

function Destination({
  item,
  nav,
  closeMenu,
}: {
  item: Item;
  nav: NavigationState;
  closeMenu?: () => void;
}) {
  const { splitProps } = useNavigationSplit(
    item.id,
    closeMenu ? { activation: "distance", onDragStart: closeMenu } : undefined,
  );
  const isSearch = item.action.kind === "search-threads";
  const label = isSearch ? "Search chats" : item.label;
  const badge = item.badge;
  const shortcut = (isSearch || nav.isShortcutModifierHeld) && item.shortcut;
  const props = {
    ...splitProps,
    className: "pc-nav-row",
    "data-action": item.action.kind,
    "aria-current": item.id === nav.activeItemId ? ("page" as const) : undefined,
    "aria-keyshortcuts": item.shortcut?.ariaKeyShortcuts,
    "aria-label": badge ? `${label}, ${badge.label}` : label,
    disabled: item.isLoading || item.isDisabled,
    onClick: (event: React.MouseEvent) =>
      nav.actions.activate(item.id, {
        target: event.metaKey || event.ctrlKey ? "split" : "current",
      }),
  };
  const content = (
    <>
      <NavigationIcon icon={item.icon} className="pc-nav-icon" />
      <span className="pc-nav-label">{label}</span>
      {badge && (
        <span className="pc-nav-badge" data-tone={badge.tone} aria-hidden="true">
          {badge.count != null && badge.count > 99 ? "99+" : (badge.count ?? badge.text)}
        </span>
      )}
      {shortcut && <kbd>{shortcut.label}</kbd>}
    </>
  );
  return closeMenu ? (
    <Menu.Item {...props} textValue={label}>
      {content}
    </Menu.Item>
  ) : (
    <button type="button" {...props}>
      {content}
    </button>
  );
}

export function Navigation() {
  const nav = useNavigation();
  const scope = usePortalScopeProps();
  const [open, setOpen] = useState(false);
  const create = nav.items.find((item) => item.action.kind === "new-thread");
  const search = nav.items.find((item) => item.action.kind === "search-threads");
  const rest = nav.items.filter((item) => item !== create && item !== search);
  return (
    <nav className="pc-nav" aria-label="Chat navigation">
      <div className="pc-nav-bar">
        {create && <Destination item={create} nav={nav} />}
        <Menu.Root open={open} onOpenChange={setOpen} modal={false}>
          <Menu.Trigger className="pc-nav-more" aria-label="More" title="More">
            <Icon name="MoreHorizontal" className="pc-nav-icon" aria-hidden="true" />
            {rest.some((item) => item.badge) && <span className="pc-nav-dot" />}
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              {...scope}
              className="pc-nav-menu"
              sideOffset={4}
              align="end"
              collisionPadding={8}
            >
              {rest.map((item) => (
                <Destination key={item.id} item={item} nav={nav} closeMenu={() => setOpen(false)} />
              ))}
              <Menu.Separator className="pc-nav-separator" />
              <Menu.Item className="pc-nav-row" onSelect={() => nav.actions.openCustomize()}>
                <Icon name="SlidersHorizontal" className="pc-nav-icon" aria-hidden="true" />
                Customize navigation
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </div>
      {search && <Destination item={search} nav={nav} />}
    </nav>
  );
}
