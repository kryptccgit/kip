import { create } from 'zustand';
import { useApp } from '../../../state/store';

// The Customize page's tabs. The one looked at last stays for the session: people go to the home screen to see what
// they did, and come back.

export type CustomizeTab = 'profiles' | 'backdrop' | 'colours' | 'layout' | 'homes' | 'text' | 'motion' | 'css';
export const TABS: Array<{ value: CustomizeTab; label: string; about: string }> = [
  { value: 'profiles', label: 'Profiles', about: 'Appearance: save how your Kip looks, make more, and swap between them. Presets, import and export.' },
  { value: 'backdrop', label: 'Backdrop', about: 'What is behind everything, behind threads, or behind the sidebar: a colour, a gradient, your own picture or video, or a moving one. Wallpaper, background.' },
  { value: 'colours', label: 'Colours and glass', about: 'Theme, accent, text and panel colours, blur and corners.' },
  { value: 'layout', label: 'Layout', about: 'Where the sidebar, the bar and the panels sit, and which buttons are shown.' },
  { value: 'homes', label: 'Home screens', about: 'Home screens of your own, with widgets.' },
  { value: 'text', label: 'Text', about: 'Size, fonts, code colours, conversation width, message bubbles.' },
  { value: 'motion', label: 'Motion', about: 'Animations: how pages and messages come in, hover effects, speed.' },
  { value: 'css', label: 'Your CSS', about: 'Style rules of your own, for what has no setting.' },
];

export const useCustomizeTab = create<{ tab: CustomizeTab; /** The home screen or part of the window the Backdrop tab is on; empty: the whole app. */ bgFor: string }>(() => ({ tab: 'profiles', bgFor: '' }));

/** The Customize page on one of its tabs, from anywhere. */
export function openCustomize(tab: CustomizeTab, bgFor = ''): void {
  useCustomizeTab.setState({ tab, bgFor });
  useApp.getState().openSettings('appearance');
}
