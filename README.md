<<<<<<< HEAD
# Architech

A local dashboard for architecture tools. Open Diagrams to draw and export system architecture, or use Workspace to write notes with headings, tables, code snippets, and live diagram previews. Add web shortcuts to the dashboard for other tools you use.

## Run on Windows

1. Start Docker Desktop in Linux containers mode.
2. Open PowerShell in this project directory and run `docker compose up --build`.
3. Open [Architech](http://localhost:8080) in Chrome or Edge.

The first build downloads the dependencies, the pinned official AWS icon package, and the Excalifont files. Once the image is built, start it offline with `docker compose up`. Stop it with `Ctrl+C`, or use `docker compose down` if it was started in the background.

## Where your work is kept

Editable diagrams are JSON files in `./diagrams`. Workspace pages and dashboard shortcuts are JSON files in its `workspace/` subfolder. To choose a different data folder, create a `.env` file next to `compose.yaml` and set `DIAGRAMS_PATH` to a host path. Use forward slashes on Windows, for example `DIAGRAMS_PATH="C:/Architecture/Diagrams"`. If you choose a folder inside OneDrive, its contents follow your OneDrive settings.

Wait for **Saved** before backing up or moving your work. Stop the app, copy the full data folder, then point `DIAGRAMS_PATH` at the copy and start the app again. Copying the full folder keeps pages and their linked diagrams together. Diagram exports go to your browser's configured download location.

If another tab saved a newer revision, use **Diagrams → Duplicate diagram** to keep your current edits as a separate file, or reopen the diagram and confirm discarding those edits. A storage failure keeps your edits open and offers **Retry**.

In Workspace, create a page and start typing. Press **Enter** for a new paragraph or **Shift+Enter** for a line break within the current paragraph. On an empty line, type `/` to find a block such as a heading, table, code snippet, or saved diagram. Code blocks detect the language as you type or paste. Type a language name to override the result.

Use **↑ / ↓** and **Enter** to choose from the slash menu. Type `#` or `##` followed by a space to start a heading, or start a code snippet with three backticks and **Enter**. In a table, **Enter** moves down and adds a row at the end, and **Alt+Enter** adds a column. Press **Ctrl+Enter** on Windows or **⌘+Enter** on macOS to continue writing below a block.

Code snippets highlight syntax as you edit. Pasting into an empty snippet formats recognized code when a formatter is available. Use **Format code** to format the whole snippet after editing. Formatting runs in your browser for JavaScript, TypeScript, Python, SQL, Terraform, JSON, YAML, HTML, CSS, and Markdown. If formatting fails, the original snippet stays in the editor.

Click a diagram's title in the page to open it in Diagrams. The preview refreshes when you return to the page. If a newer version of a page is already saved, use **Keep edits as a new page** or **Reopen saved page**.

In **New page**, choose Blank, Architecture Decision Record, Design review, or Runbook. Templates create editable headings and text blocks in the selected folder. **Search pages** finds saved titles and block text within the current Workspace or Archive view. In Diagrams, use **Used in Workspace** to find pages that embed the current diagram.

Type `/mermaid` on an empty Workspace line and choose **Mermaid** to render the source locally. The block includes a sequence and an entity-relationship example. Back up the full data folder before deploying this version. Older builds cannot open pages containing Mermaid blocks.

Open the page’s **Organize page** menu and select **Print review**. Wait for the diagrams to load, then choose **Print / Save as PDF**. The review includes saved page content and full diagrams. A missing or failed preview appears as a placeholder.

## Tasks and morning reminders

Type `/task` on an empty line or choose **Task** from **Add block**. Enter what needs doing and select a deadline. Open **Today** from the dashboard or the Workspace toolbar to see unfinished tasks due today or overdue. Click a task to jump to it in your note. Undated tasks stay in the note until you assign a deadline.

To turn on Windows reminders, open a regular PowerShell session with the .NET 10 SDK installed and run these commands from the project directory. The first command builds and registers the reminder for your current Windows account. The second sends a test notification.

```powershell
.\scripts\reminders.ps1 Install
.\scripts\reminders.ps1 Test
```

The setup reads the data folder from Docker Compose, including `DIAGRAMS_PATH`. If you run Architech outside Docker, pass `-DataPath` with your data folder. Run **Install** again if you move that folder.

The reminder checks saved notes at 8:00 a.m. Mauritius time every day, including weekends. If the PC is asleep or you are signed out, it checks again when you return that day. Docker and the browser can be closed. **Open Today** loads the task list when Architech is running. Days with no due tasks stay quiet. Windows notification and Do Not Disturb settings control how the alert appears.

Run `.\scripts\reminders.ps1 Remove` to remove the schedule. If delivery fails, check `%LOCALAPPDATA%\Architech\Reminders\reminders.log`.

## Edit a diagram

- Click a palette item to place it on the canvas or drag it to a specific location. The AWS tab shows boundaries and common services. Search to find the other service and resource icons.
- Use **Basic** for vendor-neutral traffic, integration, identity, security, data, and operations icons. Search by name or a common term such as `message bus`, `OIDC`, or `cron`.
- Drag from a component's connection point to another component. Select the arrow to edit its label or make it dashed.
- Drop a component or a smaller boundary fully inside a boundary to group it. Drag it outside to remove it from the group. When you delete a boundary, its contents stay on the canvas.
- Shift-click or drag a selection box to select multiple items. Use **Align centers** to line them up vertically or **Align middles** to line them up horizontally.
- Click blank canvas to change its background, default text color, or text style. Select an element to set its fill, label color, or AWS icon tint where available. Use **Apply** to save a color change to the diagram and **Reset** to restore the default. Double-click a component to focus its label.
- For a PNG, choose **Export** and select the diagram background, white, or transparent. The diagram background option appears after you set a canvas color. The export includes the full diagram at 2× resolution.
- Choose **Export → Draw.io (.drawio)** for editable shapes, labels, and connectors. Open the file in draw.io or draw.io Desktop. AWS icons are embedded for offline use. Draw.io handles connector routing and uses its own fonts and shapes.

## Development

Use Node.js 24 and pnpm 11.25.0. Run `pnpm install`, `pnpm assets`, `pnpm test`, and `pnpm build`. Run `pnpm start` to serve the production build. For hot reload, leave that server running and run `pnpm dev` in a second terminal. The development server proxies API requests to port 8080.

Run `pnpm test:browser` after the build to exercise dashboard navigation, workspace editing, the diagram editor, and PNG and draw.io downloads in installed copies of Chrome and Edge.

AWS icons come from the [AWS Architecture Center](https://aws.amazon.com/architecture/icons/). The app uses [Excalifont](https://github.com/excalidraw/excalidraw/tree/v0.18.0/packages/excalidraw/fonts/Excalifont) and [Inter](https://rsms.me/inter/) under the SIL Open Font License.
=======
# personal-architech-tools
This is a set of tools i opensource to help manage my development works
>>>>>>> 37d2ef9a170e3dbbbe345cb5688ab3bb61082c98
