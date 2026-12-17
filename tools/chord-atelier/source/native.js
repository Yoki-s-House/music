'use strict';

(() => {
  const available = () => !!(window.NativeAndroid && typeof window.NativeAndroid.beginPdf === 'function');
  function readChunk(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('无法读取 PDF，请重试'));
      reader.readAsDataURL(blob);
    });
  }
  window.AndroidHost = {
    available,
    async exportPdf(file, mode) {
      if (!available()) throw new Error('安卓导出功能尚未准备好');
      if (!file || file.size < 5 || file.size > 20 * 1024 * 1024) throw new Error('PDF 文件过大，请分段导出');
      if (mode !== 'save' && mode !== 'share') throw new Error('导出方式无效');
      const bridge = window.NativeAndroid;
      const token = bridge.beginPdf(file.name || '双轨编排.pdf', mode, file.size);
      if (!token) throw new Error('请先完成上一次保存或分享，再试一次');
      try {
        for (let offset = 0; offset < file.size; offset += 24576) {
          const encoded = await readChunk(file.slice(offset, offset + 24576));
          if (!bridge.appendPdf(token, encoded)) throw new Error('PDF 传输未完成，请重试');
        }
        if (!bridge.finishPdf(token)) throw new Error('PDF 未完成，请重试');
      } catch (error) {
        try { bridge.cancelPdf(token); } catch {}
        throw error;
      }
    }
  };
  window.onNativePdfResult = message => {
    const status = document.getElementById('pdfStatus');
    if (status) status.textContent = message;
  };
})();
