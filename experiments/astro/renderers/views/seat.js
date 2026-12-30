import { h } from 'vue';
import Seat from '../src/Seat.vue';

export function seat({ code, title, detail }) {
  return h(Seat, { code, title }, { default: () => h('strong', null, detail) });
}
