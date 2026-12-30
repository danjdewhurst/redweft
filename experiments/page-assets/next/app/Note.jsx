'use client';
import styles from './Note.module.css';
import '../assets/note.js';

function Label({ className }) {
  return <small className={className}><span className="title">Waterside</span></small>;
}

export default function Note({ title, pick }) {
  return <article data-pick={pick}>
    <h2 className={styles.title}>{title}</h2>
    <Label className={styles.stamp} />
  </article>;
}
