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
