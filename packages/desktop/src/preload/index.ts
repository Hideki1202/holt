import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import { CHANNELS, type HoltBridge } from '../shared/bridge';

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.off(channel, listener);
}

const bridge: HoltBridge = {
  invoke: (name, input) => ipcRenderer.invoke(CHANNELS.invoke, name, input),
  pickFolder: () => ipcRenderer.invoke(CHANNELS.pickFolder),
  pickImage: () => ipcRenderer.invoke(CHANNELS.pickImage),
  watch: (projectId) => ipcRenderer.invoke(CHANNELS.watch, projectId),
  initialProject: () => ipcRenderer.invoke(CHANNELS.initialProject),
  onChanged: (callback) => subscribe(CHANNELS.changed, callback),
  onOpenProject: (callback) => subscribe(CHANNELS.openProject, callback),
  platform: process.platform,
};

contextBridge.exposeInMainWorld('holt', bridge);
