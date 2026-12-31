if (window.lights?.paint) window.lights.lens = colour => button => window.lights.paint(button, colour);
dispatchEvent(new CustomEvent('lights', { detail: 'run:lens' }));
