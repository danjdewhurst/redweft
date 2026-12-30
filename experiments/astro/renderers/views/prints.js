import { createElement } from 'react';
import Prints from '../src/Prints.jsx';

export function prints({ code, title, detail }) {
  return createElement(Prints, { code, title }, createElement('strong', null, detail));
}
