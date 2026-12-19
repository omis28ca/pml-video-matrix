# Browser verification

Checked in the Codex in-app browser against a separate localhost simulation instance on December 3, 2026. No physical controller commands were sent and the normal app state directory was not initialized.

- Created a temporary first administrator and reached the staff screen grid.
- Reviewed and applied `Show TX-2 on all screens`; all ten video receiver cards reflected the simulated result.
- Edited RX-5 to Lobby TV, changed its index from 1 to 55, and added Front TV as an alias. Confirmed the saved directory row kept stable ID 1095.
- Reviewed `Show TX-1 on Front TV`; the preview resolved one target, Lobby TV. Applied the simulation successfully.
- Created the Lobby group containing Lobby TV and verified it appeared in the staff group filters.
- Saved an Opening Setup preset from current routing and verified its recall preview contained all ten assigned screens, including Lobby TV.

Regression found and fixed: a hidden input named `id` shadows `HTMLFormElement.id`. Form dispatch now reads the form identifier with `getAttribute('id')`. Device and group saves were repeated successfully after this fix.

Browser verification used the desktop viewport. Mobile breakpoint CSS is included but has not been visually verified on a phone. Physical firmware 4.7.0 compatibility remains unverified.

## Tablet pass

Verified the current live app at 768×1024 portrait and 1024×768 landscape on December 3, 2026. Physical tablet hardware was not used.

- Bottom navigation remained visible with labeled icons in both orientations.
- Visible buttons met the minimum 48-pixel height/44-pixel width check; ordinary controls and form inputs use 52-pixel heights.
- Document width matched viewport content width without horizontal scrolling in Screens, Sources, and the card-based device directory.
- Selected RX-BAR-RIGHT and TX-1-CABLE BOX, opened the persistent bar's route review, and canceled. No route was applied.
- Selection updates retained the existing page rather than rebuilding it. Navigation started the destination at the top.
- Inspected the device editor's 52-pixel inputs and canceled without saving.
- Verified the real transmitter snapshot in the landscape source grid. Portrait uses two columns; landscape uses three.
- Restored the normal browser viewport after verification. No server restart or credential reset was needed.

## PIN-first sign-in pass

Verified the isolated simulation login at 768×1024 portrait and 1024×768 landscape on December 18, 2026.

- Replaced the desktop-style password form with a 3×4 on-screen PIN keypad.
- Confirmed the fourth digit enables sign-in, entry stops at six digits, and Clear/Delete update the status.
- Keypad targets measured 54 pixels high in the compact landscape layout; the sign-in target measured 52 pixels.
- Confirmed both viewports have no horizontal or vertical document overflow.
- Confirmed daily sign-in needs only a PIN; account names remain an administrator-managed detail.
- Browser console verification found no warnings or errors. Physical tablet testing remains pending.

## Source-to-screen workspace pass

Verified the isolated simulation home page at 768×1024 portrait and 1024×768 landscape on December 18, 2026.

- Sources remain in a left rail while available screens and their current assignments remain on the right.
- Confirmed tap-source/tap-screen immediately opens the existing single-screen route confirmation.
- Confirmed pointer drag from TX-3 to RX-2 opens the correct confirmation and updates the screen after applying the simulation.
- Compact screen tiles show a Playing badge and source name; the thumbnail/eye control opens a large preview modal. Live mode requests the existing authenticated source snapshot endpoint.
- All 9 sources and all 10 screens ended above the bottom navigation in both tested orientations. Landscape used five screen columns; portrait used three.
- Confirmed pointer drag still targets the compact screen tiles and opens the correct route confirmation.
- Confirmed each source presents a recognizable staff icon and label, and the same icon appears on a screen card after routing that source.
- Confirmed an administrator can change a source's staff icon from the device editor.
- Confirmed the main Groups tab can create a named group from selected screens.
- Confirmed saved groups appear before individual screens with a distinct Group badge, member count, and member names.
- Confirmed tapping a selected source and then a group opens one review containing every screen in that group.
- Confirmed the multi-screen selection bar, counts, checkmarks, Select all, and Review selection controls are absent.
- Both tested sizes matched document width without horizontal overflow. Physical touch hardware testing remains pending.
