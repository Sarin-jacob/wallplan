# Wallplan

Plan a wall of picture frames before the first nail. Photograph your frames and your wall, try different arrangements at real scale, then print where every nail goes.

- **Frames**: take a photo of each frame (an angle is fine), drag four corners onto its outside edge, type its outside size. Wallplan straightens the photo so the frame is drawn true to size. Optional hanger info (wire, one hook, or two D-rings) turns into nail positions later.
- **Wall**: photograph the wall and set the scale, either by marking the corners of an area you measured, or by taping an A4 sheet to the wall and marking that. Then mark what is already there: things to keep clear (switches, sockets, a TV), old nail holes, and frames already hanging (these become frames in your library, at the spot they hang now, in a layout called "As it is now").
- **Plan**: drag frames on the real wall photo with snapping to edges, centres, the eye-level line and an even gap. Live readouts show the gap to each neighbour and the distance to the floor. Generators: salon cluster, tight offset (close gaps, edges staggered on purpose so nothing reads as rows or columns), spiral (largest in the middle, winding outward), salon columns, grid, single row, symmetric and staircase, each with options and a shuffle. Or arrange by hand: start from an empty layout (or Clear), tap frames to put them up and drag them into place. Lock frames you like and rearrange the rest. Arrangements keep clear of marked items.
- **Compare**: every layout side by side at the same scale.
- **Hanging guide**: a printable sheet with the layout numbered in hanging order and, for each frame, its edges and nail positions measured from the left of the wall and up from the floor.

Works on a phone (photos, corner picking with a magnifier, pinch to zoom) and on a desktop (mouse, wheel zoom, arrow keys to nudge, R to turn, Delete to take off, Ctrl+Z to undo).

## Run it

With Docker (see [`compose.yml`](compose.yml), an example to adapt):

```sh
docker compose up -d --build     # http://localhost:8080
```

The image is the static server binary plus the built web app on `scratch`. It idles at a few MB of memory. Data lives in `./data`. It is fine to stop it when idle (for example with Sablier): the app retries for up to a minute while the server starts.

Without Docker you need Go 1.23+ and Node 20+:

```sh
cd web && npm ci && npm run build && cd ..
go run .            # http://localhost:8080
```

### Settings

Server (environment variables):

| Variable | Default | Meaning |
|---|---|---|
| `ADDR` | `:8080` | listen address |
| `DATA_DIR` | `./data` | where projects and photos are stored |
| `STATIC_DIR` | `./web/dist` | the built web app |
| `MAX_UPLOAD_MB` | `20` | largest image upload |
| `MAX_PROJECT_KB` | `2048` | largest saved project |

App defaults (eye level 145 cm, default gap, snapping distance, photo sizes, reference sheets, stair slope) are in [`web/src/config.js`](web/src/config.js).

**There is no login.** Anyone who can reach Wallplan can see and change every wall. Put it behind your reverse proxy's authentication (Traefik forward auth, Cloudflare Access, a VPN) if it is reachable from outside your network.

## Data

```
data/projects/<id>/project.json   frames, wall, marked items, layouts (all sizes in cm)
data/projects/<id>/img/           photos: originals (shrunk to 2400 px) and straightened copies
data/trash/<id>-<time>/           deleted walls are moved here, never erased
```

Saves are checked against a revision number, so two devices editing the same wall can't overwrite each other: the second one reloads the newer version. Photos a project no longer mentions are removed an hour after they stop being used.

## Develop

```sh
ADDR=:8090 go run .          # API on :8090
cd web && npm run dev        # app on :5185, forwards /api to :8090
go test ./...                # server tests
cd web && npm test           # layout, hanging and homography tests
```

Frontend: Vite, plain JavaScript and Tailwind v4, no framework. The look is the **Salon** theme from Atelier (`web/src/theme.css` is its Tailwind export). Server: Go standard library only.

## Accuracy

What comes out is as good as what goes in. The frame sizes you type are used as-is, and a wall photo taken at a steep angle or with a wide-angle lens (barrel distortion) bends straight lines that a four-corner correction can't fix. Measure the outside of each frame with a tape, stand back and zoom in a little for the wall photo, and check one or two nail marks with a tape before drilling.
