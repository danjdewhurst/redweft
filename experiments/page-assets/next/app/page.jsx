import Note from './Note';
import Key from './Key';
import leaf from '../assets/leaf.svg';
import '../assets/field.css';

export default function Page() {
  return <>
    <a href="#key">Skip to field key</a>
    <div data-guide=""><img src={leaf.src} alt="" width="48" height="48" /><h1>River plants</h1></div>
    <Note title="Soft rush" pick="no" />
    <Note title="Yellow iris" pick="yes" />
    <Key />
  </>;
}
