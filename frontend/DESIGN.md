# Solara Core interface

The game and public pages share the palette in `src/solara.css`. Use the Tailwind utilities mapped in `src/index.css` such as `bg-card`, `border-border`, `text-foreground`, `text-subtle` and `text-primary`. Use the same CSS variables for SVG strokes and inline chart styles.

- Use the deep blue-black background for the map and page canvas. Raise persistent tools one step to the card color. Separate rows with a single border.
- Reserve solar orange for the selected item, focus and the main action in each decision. Keep destructive actions red and give status indicators a text label or icon.
- Set interface text in Space Grotesk. Use tabular figures for coordinates and countdowns. Align numeric columns on the right.
- Use 4px corners and an 8px spacing rhythm. Keep resource and fleet rows compact. Leave more space around headings and primary controls.
- Keep panoramic artwork on the public page and planet overview. Inside the game, let the map, planet and ship art carry the setting. Keep text and controls on solid surfaces.
- Write actions as specific verbs such as “Queue upgrade” or “Send fleet”. Show costs, durations and consequences next to the action.


## Distribution

Space Grotesk is served locally with its copyright and SIL Open Font License in `public/fonts/space-grotesk.txt`. Keep both files together. Vite writes bundled dependency notices to `dist/third-party-licenses.txt` during production builds. Deploy the notices alongside the app. Build with the configured Clerk publishable key so the bundle includes the game and its dependencies.

## Playing on small screens

The game shell keeps one scroll area between the resource bar and navigation. At 1000px and below, the four most frequent destinations move to the bottom bar. The More menu holds the complete route list. Keep planet switching and exact resource values available from any screen.

Use a 16px base size, 13–14px secondary labels and title case headings. Reserve large illustrations for orientation on the overview. On action screens, keep art next to the object it represents. Show costs, durations and actions together. Put descriptions and secondary stats in expandable rows. Buildings and ships share the OrderRow component, which responds to the width of the list.

Keep the same material colors in the header, costs and charts. Titanium uses chart-2, silicate chart-3, isotope chart-4 and flux chart-5. Include icons or labels with color. Give touch users a button alternative to drag or hover interactions.
