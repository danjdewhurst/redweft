import { actions, isInputError } from 'astro:actions';
import { connect } from './editor.js';

connect(async input => {
  const { data, error } = await actions.save(input);
  if (!error) return { data };
  const caption = isInputError(error) && error.fields.caption?.[0];
  return caption ? { field: 'caption', error: caption } : { error: error.message, conflict: error.status === 409 };
});
