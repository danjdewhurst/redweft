import { station, stop } from '../../../edition.mjs';

export const dynamicParams = false;
export const generateStaticParams = () => [{ stop }];

export default function Guide() {
  return <><h1>{station}</h1><p>Step-free access from the market square.</p></>;
}
