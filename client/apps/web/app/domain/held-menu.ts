// The lift that ends a finger held for a list's menu is not also a press on the row under it, which would open it.

const AFTER_MENU_MS = 1500;

export interface HeldMenuLift {
  notePointer: (event: PointerEvent) => void;
  menuOpened: (open: boolean) => void;
  swallowLift: (event: MouseEvent) => void;
}

export function useHeldMenuLift(): HeldMenuLift {
  let menuHeldAt = 0;
  let pressedBy = "mouse";

  return {
    notePointer: (event) => {
      pressedBy = event.pointerType;
    },
    menuOpened: (open) => {
      if (open && pressedBy === "touch") menuHeldAt = Date.now();
    },
    swallowLift: (event) => {
      if (Date.now() - menuHeldAt < AFTER_MENU_MS) {
        event.preventDefault();
        event.stopPropagation();
        menuHeldAt = 0;
      }
    }
  };
}
