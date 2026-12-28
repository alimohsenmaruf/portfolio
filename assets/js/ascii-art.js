import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, Quality } from '../vendor/mediabunny.min.mjs';

globalThis[Symbol.for('mediabunny:workerUrl')] = new URL('../vendor/mediabunny.worker.js', import.meta.url);

(() => {
  const fileInput = document.querySelector('#video-file');
  const video = document.querySelector('#source-video');
  const canvas = document.querySelector('#ascii-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const empty = document.querySelector('#preview-empty');
  const detail = document.querySelector('#detail');
  const detailValue = document.querySelector('#detail-value');
  const exportButton = document.querySelector('#export');
  const download = document.querySelector('#download');
  const status = document.querySelector('#tool-status');
  const errorDialog = document.querySelector('#error-dialog');
  const errorMessage = document.querySelector('#error-message');
  const errorClose = document.querySelector('#error-close');
  const previewState = document.querySelector('#preview-state');
  const timeLabel = document.querySelector('#video-time');
  const chars = ' .:-=+*#%@';
  const sample = document.createElement('canvas');
  const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
  let sourceUrl = '';
  let outputUrl = '';
  let recorder = null;
  let chunks = [];
  let exporting = false;
  let lastPaint = 0;

  function showError(message) {
    errorMessage.textContent = message;
    if (!errorDialog.open) errorDialog.showModal();
    errorClose.focus();
  }

  async function convertToMp4(webmBlob) {
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(webmBlob) });
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input,
      output,
      video: { codec: 'avc', quality: new Quality('high') },
      audio: { codec: 'aac' }
    });
    if (!conversion.isValid) throw new Error('This browser cannot encode the finished reel as a compatible H.264 MP4. Try a recent Safari or Chrome browser.');
    conversion.onProgress = progress => {
      status.textContent = `Preparing MP4 for sharing · ${Math.min(99, Math.floor(progress * 100))}%`;
    };
    await conversion.execute();
    if (!output.target.buffer) throw new Error('The browser could not finish preparing the MP4 file.');
    return new Blob([output.target.buffer], { type: 'video/mp4' });
  }

  errorClose.addEventListener('click', () => errorDialog.close());
  errorDialog.addEventListener('click', event => {
    if (event.target === errorDialog) errorDialog.close();
  });

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return '00:00';
    const value = Math.max(0, Math.floor(seconds));
    return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  }

  function paintFrame() {
    const width = Number(detail.value);
    const rows = Math.round(width * 16 / 9 * 0.52);
    const cellW = canvas.width / width;
    const cellH = canvas.height / rows;
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!video.videoWidth || !video.videoHeight) return;

    const targetRatio = 9 / 16;
    const sourceRatio = video.videoWidth / video.videoHeight;
    let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
    if (sourceRatio > targetRatio) {
      sw = video.videoHeight * targetRatio;
      sx = (video.videoWidth - sw) / 2;
    } else {
      sh = video.videoWidth / targetRatio;
      sy = (video.videoHeight - sh) / 2;
    }
    sample.width = width;
    sample.height = rows;
    sampleCtx.drawImage(video, sx, sy, sw, sh, 0, 0, width, rows);
    const pixels = sampleCtx.getImageData(0, 0, width, rows).data;
    let low = 255, high = 0;
    const brightness = new Uint8Array(width * rows);
    for (let p = 0; p < brightness.length; p++) {
      const i = p * 4;
      const value = Math.round(pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722);
      brightness[p] = value;
      if (value < low) low = value;
      if (value > high) high = value;
    }
    const span = Math.max(1, high - low);
    ctx.fillStyle = '#eeeeee';
    ctx.font = `700 ${cellH * .92}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'top';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < width; x++) {
        const normalized = Math.max(0, Math.min(1, (brightness[y * width + x] - low) / span));
        const character = chars[Math.round(normalized * (chars.length - 1))];
        if (character !== ' ') ctx.fillText(character, x * cellW, y * cellH, cellW);
      }
    }
  }

  function animate(now) {
    requestAnimationFrame(animate);
    if (!video.videoWidth || video.paused || now - lastPaint < 33) return;
    lastPaint = now;
    paintFrame();
    timeLabel.textContent = formatTime(video.currentTime);
    if (exporting && video.duration) status.textContent = `Rendering reel · ${Math.min(100, Math.floor(video.currentTime / video.duration * 100))}%`;
  }

  function stopRecording() {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      showError('Choose a video file to continue.');
      fileInput.value = '';
      return;
    }
    if (file.size > 150 * 1024 * 1024) {
      showError('That file is over 150 MB. Choose a smaller video.');
      fileInput.value = '';
      return;
    }
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = '';
    download.hidden = true;
    sourceUrl = URL.createObjectURL(file);
    video.src = sourceUrl;
    video.loop = true;
    video.muted = true;
    empty.hidden = true;
    exportButton.disabled = true;
    status.textContent = 'Loading video…';
    previewState.textContent = 'LOADING VIDEO';
    video.load();
    try {
      await new Promise((resolve, reject) => {
        video.addEventListener('loadedmetadata', resolve, { once: true });
        video.addEventListener('error', () => reject(new Error('This video could not be opened by your browser. Try MP4 or WebM.')), { once: true });
      });
      exportButton.disabled = false;
      status.textContent = 'Ready to render. The portrait preview uses a centered crop.';
      previewState.textContent = 'PREVIEWING';
      await video.play();
    } catch (error) {
      status.textContent = 'Choose another video to try again.';
      showError(error.message || 'Could not load this video.');
      previewState.textContent = 'VIDEO ERROR';
      empty.hidden = false;
    }
  });

  detail.addEventListener('input', () => {
    detailValue.value = `${detail.value} columns`;
    detailValue.textContent = `${detail.value} columns`;
    paintFrame();
  });

  exportButton.addEventListener('click', async () => {
    if (!video.videoWidth || exporting) return;
    if (!window.MediaRecorder || !canvas.captureStream) {
      showError('Video export is not supported in this browser. Try a recent Chrome, Edge, or Firefox.');
      return;
    }
    const mimeType = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      showError('This browser does not have a supported video export format.');
      return;
    }
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = '';
    download.hidden = true;
    chunks = [];
    exporting = true;
    exportButton.disabled = true;
    video.loop = false;
    video.muted = false;
    try {
      const stream = canvas.captureStream(30);
      if (video.captureStream) {
        const sourceStream = video.captureStream();
        sourceStream.getAudioTracks().forEach(track => stream.addTrack(track));
      }
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = event => { if (event.data && event.data.size) chunks.push(event.data); };
      recorder.onerror = () => {
        exporting = false;
        video.muted = true;
        video.loop = true;
        exportButton.disabled = false;
        status.textContent = 'Export failed. Check the error message and try again.';
        showError('The browser could not finish encoding this video.');
        previewState.textContent = 'EXPORT FAILED';
      };
      recorder.onstop = async () => {
        exporting = false;
        video.muted = true;
        video.loop = true;
        stream.getTracks().forEach(track => track.stop());
        const recordedBlob = new Blob(chunks, { type: mimeType });
        let blob = recordedBlob;
        let extension = mimeType.includes('mp4') ? 'mp4' : 'webm';
        if (extension === 'webm') {
          status.textContent = 'Preparing an MP4 for social media…';
          previewState.textContent = 'CONVERTING TO MP4';
          try {
            blob = await convertToMp4(recordedBlob);
            extension = 'mp4';
          } catch (error) {
            exportButton.disabled = false;
            status.textContent = 'MP4 conversion failed. Try a recent Safari or Chrome browser.';
            previewState.textContent = 'MP4 CONVERSION FAILED';
            showError(error.message || 'This device could not convert the reel to MP4.');
            video.currentTime = 0;
            video.play().catch(() => {});
            return;
          }
        }
        exportButton.disabled = false;
        outputUrl = URL.createObjectURL(blob);
        download.href = outputUrl;
        download.download = `ascii-reel.${extension}`;
        download.hidden = false;
        status.textContent = `Your MP4 reel is ready · ${(blob.size / 1024 / 1024).toFixed(1)} MB`;
        previewState.textContent = 'EXPORT READY';
        video.currentTime = 0;
        video.play().catch(() => {});
      };
      video.currentTime = 0;
      paintFrame();
      recorder.start(250);
      await video.play();
      status.textContent = 'Rendering reel · 0%';
      previewState.textContent = 'RENDERING';
      video.onended = stopRecording;
    } catch (error) {
      exporting = false;
      video.muted = true;
      video.loop = true;
      exportButton.disabled = false;
      status.textContent = 'Export failed. Check the error message and try again.';
      showError(error.message || 'Could not start the video export.');
    }
  });

  video.addEventListener('timeupdate', () => { timeLabel.textContent = formatTime(video.currentTime); });
  requestAnimationFrame(animate);
  window.addEventListener('pagehide', () => {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    if (outputUrl) URL.revokeObjectURL(outputUrl);
  });
})();
