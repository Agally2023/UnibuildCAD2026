// Web: trigger a browser download (text, or binary such as a .glb 3D model).
export async function saveFile(name: string, data: string | Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as any], { type: 'application/octet-stream' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
