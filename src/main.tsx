import { render } from 'preact';
import { App } from './app';
import { init } from './store';
import './sheets'; // registers auto-sync
import './styles.css';

render(<App />, document.getElementById('app')!);
init();
