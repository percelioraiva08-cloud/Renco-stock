import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';

interface RencoLogoProps {
  className?: string;
  circle?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'auto';
}

const APP_ICON_SRC = '/assets/aistudio/renco-armazem-icone-v2-escuro_56d66156.png';

export const RencoLogo: React.FC<RencoLogoProps> = ({
  className = '',
  circle = true,
  size = 'md',
}) => {
  const { t } = useLanguage();
  const iconSizes: Record<NonNullable<RencoLogoProps['size']>, string> = {
    xs: 'w-6 h-6',
    sm: 'w-7 h-7',
    md: 'w-8 h-8',
    lg: 'w-10 h-10',
    xl: 'w-24 h-24 sm:w-28 sm:h-28',
    '2xl': 'w-28 h-28 sm:w-32 sm:h-32',
    auto: 'w-full h-full',
  };

  const radiusClass = circle
    ? 'rounded-full'
    : size === 'xl' || size === '2xl'
      ? 'rounded-[20px]'
      : 'rounded-xl';

  return (
    <div
      className={`inline-flex items-center justify-center aspect-square bg-[#0b0b0f] shadow-xs overflow-hidden select-none shrink-0 border border-orange-500/30 ${radiusClass} ${iconSizes[size]} ${className}`}
      title={t('shell.rencoWarehouse')}
    >
      <img
        src={APP_ICON_SRC}
        alt={t('shell.rencoWarehouse')}
        draggable={false}
        className="w-full h-full object-contain block"
      />
    </div>
  );
};
