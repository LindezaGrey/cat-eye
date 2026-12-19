# Cat Eye

Cat Eye reads blinking lights from a camera or a video file. All video processing takes place in the browser.

## How it works

1. **Mark the lights.** Draw a box around each light. Each box defines a region that Cat Eye measures separately.
2. **Follow camera movement.** With **Handheld tracking** on, Cat Eye finds distinct corners outside the boxes. It compares these points with the same points in a reference frame. When several points move together, Cat Eye moves all boxes by the same distance. This lets it follow the scene while the lights are off.
3. **Measure the light.** For each frame, Cat Eye records the time and the light level in each box. The plot shows one line per region.
4. **Identify flashes.** A threshold separates high and low levels. With **Auto** on, Cat Eye estimates the threshold from the readings.
5. **Decode the signal.** For Morse, Cat Eye uses the lengths of flashes and gaps to identify dots, dashes, letters, and words. For binary data, it reads a bit at a fixed interval or at the center of each flash in a separate clock region.

For example, point the camera at a flashing indicator on a control panel. Draw a box around the indicator. Leave the nearby screws and labels visible. Cat Eye can use those details to follow small camera movements.

## Run locally

From the project directory, run the command below.

```sh
python3 -m http.server 8123 --bind 127.0.0.1 --directory app
```

Open [Cat Eye](http://127.0.0.1:8123/). Use localhost or HTTPS for camera access.

## Deploy to GitHub Pages

In the repository, open **Settings → Pages**. Under **Build and deployment**, select **GitHub Actions** as the source.

The [Pages workflow](.github/workflows/pages.yml) publishes the contents of `app/` on each push to `main`. You can also run it from **Actions → Deploy Cat Eye to Pages**. The browser loads Vue and Mediabunny from jsDelivr.

## Analyze a light

1. Select **Start camera** or **Open file**. Drag a box around each light.
2. Drag the box to move it. Drag a corner to resize it. Use the arrow keys to move a focused box by one video pixel.
3. Select a region name to change the channel or remove the region.
4. Select the input and decoder. Place the threshold between the low and high levels, or use **Auto**.
5. Open **Decoder settings** to select a clock region, set a bit or dot duration, invert the input, or skip initial bits.

**Binary** reads one bit per clock pulse or fixed interval. **ASCII** groups bits into bytes, most significant bit first. **Morse** shows the pulse pattern and text. **Pulses** shows the duration of each high (+) and low (−) period.

Camera capture keeps the last five minutes. **Stop** releases the camera and keeps the readings for export. Restarting, changing the source, or changing the live region layout or channel starts a new capture. Camera settings show the available shutter and ISO controls.

### Decode the cat recording

1. Open `2026-12-19 18.10.18.mp4`. Pause on the first frame and enable **Handheld tracking**.
2. Draw one box around each eye. Name the left box **Clock** and the right box **Data**. Use **Brightness** for both.
3. Select **Clock** as the input and set the threshold to **72%**. Then select **Data** and set the threshold to **75%**.
4. Select **ASCII**. Open **Decoder settings** and select **Clock** as the clock. Set **Skip initial bits** to **6** and **Skip bits between bytes** to **1**.
5. Enable **Decode full recording** and select **Done**. When the scan finishes, the output shows `catse`. The last seven bits, `0110001`, appear separately.

[cat-eyes.json](app/configs/cat-eyes.json) lists the settings and exact box positions for reference. The coordinates and sizes are fractions of the first frame.

### Zoom and pan

- Scroll over a light or pinch with two fingers to zoom at that point. The **+** and **−** buttons zoom around the center of the view.
- Select the magnifier next to a region to center it and zoom in.
- Drag the background to pan. Hold **Shift** and drag to pan from inside a box. You can also drag with the middle mouse button.
- To draw a new box while zoomed in, select **Add region** first. Drag an existing box or its corners to adjust it.
- Select **Fit** to see the full frame. With the video view in focus, use **+**, **−**, the arrow keys, and **0** for the same controls.

Zoom and pan change the view only. Cat Eye measures each region in the original video frame.

### Handheld tracking

Use **Handheld tracking** for small horizontal and vertical movements. Keep the camera angle and distance steady. For a video file, pause on a clear frame before you mark the lights.

- **Tracking** means the boxes follow the scene. The plot, decoder, and CSV use the light levels at those positions.
- **Position held** means Cat Eye has too few reliable matches. It continues to measure at the last positions and tries to find the reference points again. Bring the original scene back into view or adjust a box to set a new reference.

## Inspect and export

Select **All** in the plot to see the full recording after the scan. Select a point to seek. By default, the decoder shows the signal up to the playhead. Enable **Decode full recording** in **Decoder settings** to include all scanned frames.

**Export CSV** saves all sampled frames. The first column gives the elapsed time in milliseconds. Each region has a column with its light level from 0 to 100 percent. If you used handheld tracking, the last column shows the status for each frame. The values are `tracking`, `held`, and `fixed` (tracking off).

## Code in `app/`

- `tracking.js` matches small image patches between frames and calculates the movement of the boxes.
- `viewport.js` keeps the video and the region markers aligned during zoom and pan.
- `signal.js` exports the sampler, threshold calculation, pulse detection, decoders, and CSV writer. The sampler accepts normalized region coordinates and reads a 24 × 24 grid in each region.
- `scan.js` scans video frames in a worker. For browsers or files that require playback sampling, play the video from the start to collect readings.
- `app.js` manages the sources, regions, and controls. `plot.js` draws the chart.

The cat illustrations, colors, and fonts come from the [40C3 style guide](https://events.ccc.de/congress/2026/infos/styleguide/). The font licenses are in `app/assets/`.
