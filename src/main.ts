import { controls } from './light-injection/index.ts';
import { mountControls } from './ui/controls.ts';

mountControls(controls, document.querySelector('.controls') as HTMLElement);
