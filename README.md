# System Workbench

**Draw systems. Capture decisions. Test APIs.**

System Workbench is a local engineering workspace for diagrams, design notes, API testing, and follow-up tasks.

[Quick start](#quick-start) · [Features](#features) · [Data and backups](#data-and-backups) · [Development](#development)

![System Workbench diagram editor showing an example AWS image processing pipeline and the AWS component palette](docs/images/diagram-editor.png)

## Quick start

Start Docker Desktop on Windows with Linux containers enabled. Then run these commands in PowerShell.

```powershell
git clone https://github.com/kesaven8/personal-architech-tools.git
cd personal-architech-tools
docker compose up --build
```

Open [System Workbench on localhost:8080](http://localhost:8080) in Chrome or Edge.

The first build needs internet access to download dependencies, AWS icons, and Excalifont. After the image is built, use `docker compose up` to start it offline. Press **Ctrl+C** to stop it, or run `docker compose down` if you started it in the background.

## Features

- **Diagrams** — Map systems with vendor-neutral shapes and AWS service icons. Group components inside boundaries, label connections, and export the full diagram as a 2× PNG or an editable Draw.io file.
- **Workspace** — Write architecture decision records, design reviews, and runbooks from editable templates. Organize pages in folders, search saved notes, and add tables, highlighted code, Mermaid diagrams, or previews of saved System Workbench diagrams.
- **Today** — See unfinished tasks due today or overdue, then jump straight to the task in its original note. Windows users can enable a daily reminder.
- **Bookmarks** — Save web links in color-coded folders, search by title or address, and preview saved pages.
- **Dashboard** — Open Diagrams, Workspace, Today, or Bookmarks, and save shortcuts to the web tools you use alongside them.

### Diagram editor

- Click a palette item to place it on the canvas or drag it to a specific location. Search the **Basic** or **AWS** palette by name.
- Drag between component connection points to create an arrow. Select the arrow to edit its label or make it dashed.
- Drop components or smaller boundaries fully inside a boundary to group them. Drag them out to ungroup them. Deleting a boundary keeps its contents on the canvas.
- Shift-click or drag a selection box to select multiple items. Use **Align centers** to line them up vertically or **Align middles** to line them up horizontally.
- Click blank canvas to set its background, default text color, or text style. Select an element to edit its own colors or AWS icon tint where available.
- In **Export**, choose a PNG background (diagram color, white, or transparent) or **Draw.io (.drawio)**. Draw.io exports embed AWS icons for offline use.

#### Code Flow

![Order checkout flow in System Workbench with a decision, an early return, a linked payment subprocess, and a retry path](docs/images/code-flow-editor.png)

- In **Basic → Code Flow**, use **Start**, **Step**, **Decision**, **Subprocess**, and **End** to show what code does. Label the arrows to show when each branch runs or where a retry returns.
- Select a Code Flow shape and choose **Add next step** beside its bottom handle to place and connect the next shape in one action.
- Select a **Subprocess** and choose a saved diagram under **Linked diagram**. Open it from the subprocess in a new tab.

### Workspace

![System Workbench Workspace design review with an embedded architecture diagram and a dated task](docs/images/workspace.png)

- Open **New page** to choose a blank page or a template. Type `/` on an empty line to insert a block and use the arrow keys and **Enter** to select it.
- Type `#` or `##` followed by a space to start a heading. **Shift+Enter** adds a line break within a paragraph. **Ctrl+Enter** on Windows or **⌘+Enter** on macOS continues below a block. In a table, **Enter** moves down or adds a row, and **Alt+Enter** adds a column.
- Code blocks detect and highlight the language as you type or paste. Set the language manually or use **Format code** where a formatter is available. Formatting runs in the browser.
- Use a **Diagram** block to preview a saved diagram or a **Mermaid** block to render Mermaid source locally. Click a saved diagram’s title to edit it. In Diagrams, open **Used in Workspace** to find pages that embed it.
- Use **Organize page → Print review** to print a saved review or save it as a PDF with full diagrams.

### Tasks and Windows reminders

Type `/task` on an empty line or select **Task** from **Add block**. Assign a deadline to include the task in **Today** when it comes due. Undated tasks stay in the note.

To enable reminders, install the .NET 10 SDK and run these commands from the project directory in a regular PowerShell session.

```powershell
.\scripts\reminders.ps1 Install
.\scripts\reminders.ps1 Test
```

The reminder checks saved notes at **8:00 a.m. Mauritius time** each day, including weekends. If the PC is asleep or you are signed out, it checks again when you return that day. Docker and the browser can be closed. Windows notification settings control how alerts appear.

The setup uses the Docker Compose data folder. For a local server outside Docker, pass `-DataPath` with your data folder. Rerun **Install** to update an existing reminder helper or after moving the data folder. Use `.\scripts\reminders.ps1 Remove` to remove the schedule. The helper keeps its original install folder so reminder history carries over. For delivery errors, check `%LOCALAPPDATA%\Architech\Reminders\reminders.log`.

### Bookmarks

- Open **Bookmarks** from the dashboard. Use **New folder** to choose a folder name and color, then use **Add bookmark** to save a link. Rename, recolor, and move items with the edit controls. Deleting a folder moves its bookmarks to **Unfiled**.
- Select **Preview** for the saved address and folder. **Load page summary** sends the address and any query parameters to Microlink, with the fragment removed. Bookmark management works offline.

### API Client

- From the dashboard, open **API Client**. Choose an HTTP method, enter a full URL, and configure **Params**, **Headers**, **Authorization**, or **Body**. You can format JSON and XML before sending.
- Use **Manage environments** to define values such as `baseUrl` and `token`, then pick an **Environment** for your request. Enter `{{baseUrl}}/v1/orders` in the URL or `Bearer {{token}}` in the `Authorization` header. The browser saves ordinary values and the selected environment. Values marked **Private** are cleared when the API Client reloads or closes.
- Inspect the status, duration, response size, body, and headers. Switch between **Pretty** and **Raw**, copy text, or download the response. Redirects appear as responses so you can inspect the destination. Requests time out after 30 seconds, and response previews are capped at 5 MiB.
- Requests run from System Workbench's server. With Docker Desktop, use a URL such as `http://host.docker.internal:3000/health` for an API running on your computer. When System Workbench runs directly on your computer, use the API's normal address, such as `http://localhost:3000/health`.
- Create a collection to save requests. Collection files live in the `api-client/` subfolder of your data folder. Use the import and export controls to move System Workbench collection JSON between installs. Auth credentials, attached files, and values marked **Private** stay in the open page session. Literal URL and body text is saved as entered.

## Data and backups

Diagrams are stored as editable JSON in `./diagrams`. Workspace pages and dashboard shortcuts live in its `workspace/` subfolder. Git ignores `./diagrams` and `.env` by default. Keep a custom data folder outside the Git checkout to keep it out of repository changes. Exports go to your browser’s download location.

To choose a different data folder for Docker Compose, create a `.env` file next to `compose.yaml`. Use forward slashes in Windows paths.

```dotenv
DIAGRAMS_PATH="C:/Architecture/Diagrams"
```

To back up or move your work, wait for **Saved**, stop System Workbench, and copy the entire data folder so that pages and linked diagrams stay together. When moving the folder, update `DIAGRAMS_PATH` before restarting. If you downgrade, use a build that supports the block types in your notes. Older builds that predate Mermaid blocks cannot open pages containing them.

Docker Compose stores the bookmark database in its persistent `bookmark_library_data` volume. To include it in a backup, stop the service and run `docker compose cp diagrams:/bookmark-data/library.sqlite ./library.sqlite` before starting System Workbench again. When running directly, the default database is `bookmarks.sqlite` inside the configured data directory. System Workbench also reuses an existing standalone Bookmark Library database in your local app data directory. Set `BOOKMARK_LIBRARY_DB` to choose an explicit path.

If another tab saved a newer revision, use **Duplicate diagram** or **Keep edits as a new page** to preserve your current edits. If saving fails, use **Retry** while the edits are still open.

## Development

Use Node.js 24 and pnpm 11.25.0.

```sh
pnpm install
pnpm assets
pnpm test
pnpm build
pnpm start
```

For hot reload, leave the server running and run `pnpm dev` in a second terminal. Vite proxies API requests to port 8080. After building, run `pnpm test:browser` with Chrome and Edge installed to exercise the app and its exports.

## Credits

AWS service icons come from the [AWS Architecture Center](https://aws.amazon.com/architecture/icons/).

System Workbench uses the SIL Open Font License typefaces [Excalifont](https://github.com/excalidraw/excalidraw/tree/v0.18.0/packages/excalidraw/fonts/Excalifont) and [Inter](https://rsms.me/inter/).
