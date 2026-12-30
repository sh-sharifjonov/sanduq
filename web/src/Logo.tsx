import icon from '../../assets/brand/sanduq-icon-4.svg';

/** The app icon itself, the same on both themes. */
export const Logo = ({ size = 24 }: { size?: number }) => <img className="logo" src={icon} width={size} height={size} alt="" aria-hidden="true" draggable={false} />;
