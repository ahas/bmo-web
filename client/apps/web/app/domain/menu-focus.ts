// A menu whose item opened a dialog hands its trigger no focus (docs/web.md, 「Focus」): the menu gives the focus
// back once its leaving is drawn, which on a phone comes after the dialog has taken it, so while a dialog stands open
// the menu keeps it to itself and the focus stays in the dialog. A dialog holding the menu's trigger, as a phone's
// drawer holds the sidebar's rows, is not one the menu opened.

/** A menu content's `onCloseAutoFocus`: refused while a dialog that does not hold `trigger` stands open. */
export function keepDialogFocus(event: Event, trigger?: Element | null): void {
  const dialogs = [...document.querySelectorAll('[role="dialog"][data-state="open"]')];

  if (dialogs.some((dialog) => !trigger || !dialog.contains(trigger))) event.preventDefault();
}
