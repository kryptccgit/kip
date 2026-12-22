// This computer's addresses for the phone page, the one a phone can most likely reach first: the QR code is made of it.

/** Networks a phone is not on: virtual machines, containers, tunnels. By the interface's name. */
const VIRTUAL = /virtualbox|vmware|vmnet|vboxnet|vethernet|hyper-v|wsl|docker|podman|^br-|virbr|^lxdbr|^veth|^vnic|^bridge1\d\d|tailscale|^utun|^tun\d|^wg\d|zerotier/i;
/** 192.168.56 is VirtualBox's own network, which Windows may name just "Ethernet 2". */
const unreachable = (a: { name: string; ip: string }): boolean => VIRTUAL.test(a.name) || a.ip.startsWith('192.168.56.');
const rank = (ip: string): number => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);

/** Home networks first, virtual ones last. None is dropped: a phone on Tailscale can use that address. */
export const homeFirst = (list: Array<{ name: string; ip: string }>): string[] =>
  [...list].sort((a, b) => Number(unreachable(a)) - Number(unreachable(b)) || rank(a.ip) - rank(b.ip)).map((a) => a.ip);
