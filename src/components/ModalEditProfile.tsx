import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Mail,
  Briefcase,
  Building,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Camera,
  Upload,
  Trash2,
  Palette,
  Shield,
  Save,
  Wrench,
  Anchor,
  ShieldCheck,
  HardHat,
  Sparkles,
} from 'lucide-react';
import { AppUser } from '../types';
import { authService } from '../services/authService';
import { AvatarCreator } from './AvatarCreator';
import { AvatarConfig } from '../utils/industrialAvatars';
import { useLanguage } from '../i18n/LanguageContext';

interface ModalEditProfileProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AppUser | null;
  onUpdateUser: (updatedUser: AppUser) => void;
  defaultTab?: 'profile' | 'avatar';
}

export const ModalEditProfile: React.FC<ModalEditProfileProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUpdateUser,
  defaultTab = 'profile',
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'profile' | 'avatar'>(defaultTab);

  // Estados dos campos do perfil
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [cargo, setCargo] = useState('');
  const [departamento, setDepartamento] = useState('');
  const [avatar, setAvatar] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Inicializar dados quando o modal abre ou o currentUser muda
  useEffect(() => {
    if (isOpen) {
      const session = currentUser || authService.getCurrentSession();
      if (session) {
        setNome(session.nome || '');
        setEmail(session.email || '');
        setCargo(session.cargo || '');
        setDepartamento(session.departamento || '');
        setAvatar(session.avatar || '');
      }
      setPassword('');
      setConfirmPassword('');
      setFeedback(null);
      setActiveTab(defaultTab);
    }
  }, [isOpen, currentUser, defaultTab]);

  if (!isOpen) return null;

  // Upload de foto local do utilizador
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFeedback({
        type: 'error',
        message: t('modals.errSelectValidImage'),
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_SIZE = 220;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_SIZE) {
            height = Math.round((height * MAX_SIZE) / width);
            width = MAX_SIZE;
          }
        } else {
          if (height > MAX_SIZE) {
            width = Math.round((width * MAX_SIZE) / height);
            height = MAX_SIZE;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.88);
          setAvatar(compressedDataUrl);
          setFeedback({
            type: 'success',
            message: t('modals.photoUploadedConfirm'),
          });
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Callback ao selecionar ou criar avatar industrial
  const handleSelectIndustrialAvatar = (dataUrl: string, config?: AvatarConfig) => {
    setAvatar(dataUrl);
    setFeedback({
      type: 'success',
      message: config
        ? `Avatar industrial "${config.name || 'Personalizado'}" selecionado! Clique em Guardar Alterações para gravar no perfil.`
        : t('modals.industrialAvatarSelected'),
    });
    // Muda de volta para a aba de dados do perfil para revisão
    setActiveTab('profile');
  };

  // Submissão do perfil
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!nome.trim()) {
      setFeedback({ type: 'error', message: t('modals.displayNameEmptyErr') });
      return;
    }

    if (password || confirmPassword) {
      if (password !== confirmPassword) {
        setFeedback({
          type: 'error',
          message: t('modals.passwordMismatch'),
        });
        return;
      }
      if (password.length < 3) {
        setFeedback({
          type: 'error',
          message: t('modals.passwordMin3'),
        });
        return;
      }
    }

    setIsSaving(true);
    setFeedback(null);

    try {
      const activeUserId = currentUser?.id || authService.getCurrentSession()?.id || 'usr-admin-master';
      const result = await authService.updateProfile(activeUserId, {
        nome: nome.trim(),
        avatar: avatar,
        email: email.trim(),
        cargo: cargo.trim(),
        departamento: departamento.trim(),
        password: password.trim() ? password.trim() : undefined,
      });

      if (result.success && result.user) {
        onUpdateUser(result.user);
        setFeedback({
          type: 'success',
          message: password
            ? t('modals.profilePasswordSaved')
            : t('modals.profileAvatarSaved'),
        });
        setPassword('');
        setConfirmPassword('');
        setTimeout(() => {
          onClose();
        }, 1200);
      } else {
        setFeedback({
          type: 'error',
          message: result.error || t('modals.errUpdateProfile'),
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || t('modals.errUnexpectedSaveProfile'),
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-white dark:bg-slate-900 flex flex-col w-full h-[100dvh] overflow-hidden animate-in fade-in duration-150">
      <div className="bg-white dark:bg-slate-900 w-full h-full flex flex-col overflow-hidden">
        {/* Cabeçalho do Modal */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 lg:px-8 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-slate-900 dark:to-blue-950/20 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-md shadow-blue-500/20 shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-lg font-black text-gray-900 dark:text-white truncate">
                  {t('modals.editProfileAvatarTitle')}</h3>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-600 text-white shadow-2xs shrink-0">
                  {currentUser?.funcao === 'ADMIN'
                    ? t('topbar.roleAdminLabel')
                    : currentUser?.funcao === 'OPERADOR'
                    ? t('topbar.roleOperatorLabel')
                    : currentUser?.funcao || t('banner.user')}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-gray-500 dark:text-slate-400 mt-0.5 line-clamp-2 sm:line-clamp-none">
                {t('modals.editProfileSubtitle')}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-slate-300 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            title={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de Navegação entre Abas */}
        <div className="px-4 sm:px-6 lg:px-8 py-2.5 border-b border-gray-100 dark:border-slate-800 bg-gray-50/60 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-gray-200/70 dark:bg-slate-800 rounded-xl border border-gray-300/60 dark:border-slate-700 text-xs font-bold w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`flex-1 sm:flex-none justify-center px-3.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'profile'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              <span>{t('modals.profileData')}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('avatar')}
              className={`flex-1 sm:flex-none justify-center px-3.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'avatar'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="flex items-center gap-1.5 flex-wrap">
                <span>{t('modals.avatarCreator')}</span>
                <span className="hidden md:inline-block text-[9px] bg-amber-500/20 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-black uppercase">
                  {t('modals.mechanicPortSupervision')}</span>
              </span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[11px] text-gray-500 dark:text-slate-400">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>{t('modals.activeSessionColon')} <b>@{currentUser?.username || 'admin'}</b></span>
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div className="px-5 sm:px-6 pt-3">
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 animate-in fade-in ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
              )}
              <span>{feedback.message}</span>
            </div>
          </div>
        )}

        {/* Conteúdo Dinâmico por Aba */}
        <div className="p-4 sm:p-6 lg:p-8 overflow-y-auto flex-1 min-h-0">
          {/* ABA 1: DADOS DO PERFIL & AVATAR ATUAL */}
          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="w-full h-full flex flex-col justify-between space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
                {/* Coluna Esquerda: Foto/Avatar & Ações Rápidas */}
                <div className="lg:col-span-4 xl:col-span-3 flex flex-col items-center p-5 rounded-2xl bg-gray-50 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700/80 text-center space-y-3">
                  <div className="relative group">
                    <div className="w-28 h-28 rounded-full overflow-hidden shadow-xl border-4 border-white dark:border-slate-700 bg-[#B8D3E6] flex items-center justify-center ring-4 ring-blue-500/20">
                      {avatar ? (
                        <img src={avatar} alt={nome} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-3xl font-black text-amber-800 font-mono">
                          {nome ? nome.slice(0, 2).toUpperCase() : 'PR'}
                        </span>
                      )}
                    </div>
                    <label
                      htmlFor="modal-profile-avatar-upload"
                      className="absolute -bottom-2 -right-2 p-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-md cursor-pointer transition flex items-center justify-center"
                      title={t('modals.uploadDevicePhoto')}
                    >
                      <Camera className="w-4 h-4" />
                    </label>
                    <input
                      id="modal-profile-avatar-upload"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handlePhotoUpload}
                    />
                  </div>

                  <div>
                    <h4 className="text-xs font-bold text-gray-900 dark:text-white">{t('modals.profilePhotoAvatar')}</h4>
                    <p className="text-[10.5px] text-gray-400 mt-0.5">{t('modals.visibleTopbarAudit')}</p>
                  </div>

                  {/* Botões de Ação para Avatar */}
                  <div className="w-full space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab('avatar')}
                      className="w-full py-2 px-3 text-xs font-bold bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-xl shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{t('modals.createIndustrialAvatar')}</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <label
                        htmlFor="modal-profile-avatar-upload"
                        className="flex-1 py-1.5 px-2 text-[11px] font-bold bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 border border-gray-300 dark:border-slate-700 hover:bg-gray-100 rounded-lg cursor-pointer transition flex items-center justify-center gap-1"
                      >
                        <Upload className="w-3 h-3 text-blue-500" />
                        <span>{t('modals.uploadPhoto')}</span>
                      </label>

                      {avatar && (
                        <button
                          type="button"
                          onClick={() => setAvatar('')}
                          className="py-1.5 px-2.5 text-[11px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50 hover:bg-rose-100 rounded-lg cursor-pointer transition flex items-center justify-center gap-1"
                          title={t('modals.removeCurrentAvatar')}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Informação sobre os temas industriais disponíveis */}
                  <div className="w-full p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 text-left">
                    <p className="text-[10px] font-black uppercase text-blue-800 dark:text-blue-300 flex items-center gap-1">
                      <span>{t('modals.industrialThemesColon')}</span>
                    </p>
                    <ul className="text-[9.5px] text-blue-900/80 dark:text-blue-200/80 mt-1 space-y-0.5">
                      <li>• <b>{t('modals.mechanicsColon')}</b> {t('modals.mechanicsTags')}</li>
                      <li>• <b>{t('modals.portColon')}</b> {t('modals.portTags')}</li>
                      <li>• <b>{t('modals.supervisorsColon')}</b> {t('modals.supervisorsTags')}</li>
                      <li>• <b>{t('modals.operatorsColon')}</b> {t('modals.operatorsTags')}</li>
                    </ul>
                  </div>
                </div>

                {/* Coluna Direita: Campos do Perfil & Senha */}
                <div className="lg:col-span-8 xl:col-span-9 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 lg:gap-5">
                    {/* Nome de Exibição */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                        {t('modals.displayFullName')} <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="text"
                          value={nome}
                          onChange={(e) => setNome(e.target.value)}
                          placeholder="Ex: Percélio Raiva"
                          required
                          className="w-full text-xs pl-9 pr-3 py-2 rounded-xl bg-gray-50 dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                      </div>
                    </div>

                    {/* Email */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                        {t('modals.corpEmailNotifications')}</label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="Ex: percelio.raiva@renco.it"
                          className="w-full text-xs pl-9 pr-3 py-2 rounded-xl bg-gray-50 dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                      </div>
                    </div>

                    {/* Cargo / Especialidade Técnica */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                        {t('modals.roleTechSpecialty')}</label>
                      <div className="relative">
                        <Briefcase className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="text"
                          value={cargo}
                          onChange={(e) => setCargo(e.target.value)}
                          placeholder={t('b5.phChiefMechWm')}
                          className="w-full text-xs pl-9 pr-3 py-2 rounded-xl bg-gray-50 dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                      </div>
                    </div>

                    {/* Departamento / Setor Operacional */}
                    <div>
                      <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                        {t('modals.deptOperationalSector')}</label>
                      <div className="relative">
                        <Building className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="text"
                          value={departamento}
                          onChange={(e) => setDepartamento(e.target.value)}
                          placeholder={t('b5.phMechShopPort')}
                          className="w-full text-xs pl-9 pr-3 py-2 rounded-xl bg-gray-50 dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Secção de Alteração de Senha */}
                  <div className="p-4 rounded-xl bg-gray-50/80 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700/80 space-y-3 mt-2">
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-amber-500" />
                      <h5 className="text-xs font-bold text-gray-900 dark:text-white">
                        {t('modals.changePasswordOptional')}</h5>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">
                      {t('modals.leaveBlankKeepPass')}</p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {/* Nova Senha */}
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">
                          {t('modals.newPassword')}</label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={t('modals.min3Chars')}
                            className="w-full text-xs px-3 py-1.5 pr-8 rounded-lg bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-white font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-slate-300 cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      {/* Confirmar Nova Senha */}
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1">
                          {t('modals.confirmNewPassword')}</label>
                        <div className="relative">
                          <input
                            type={showConfirmPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder={t('modals.repeatPassword')}
                            className="w-full text-xs px-3 py-1.5 pr-8 rounded-lg bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-900 dark:text-white font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-slate-300 cursor-pointer"
                          >
                            {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Botões do Rodapé */}
              <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-bold text-gray-700 dark:text-slate-300 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer"
                >
                  {t('common.cancel')}</button>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl shadow-md shadow-blue-500/20 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? t('rdaTracking.saving') : t('modals.saveProfileChanges')}</span>
                </button>
              </div>
            </form>
          )}

          {/* ABA 2: CRIADOR DE AVATARES INDUSTRIAIS (OFICINA, PORTO, SUPERVISORES, OPERÁRIOS) */}
          {activeTab === 'avatar' && (
            <div className="space-y-4">
              <div className="p-3 sm:p-4 rounded-xl bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-blue-500/10 border border-amber-200/50 dark:border-amber-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-500 text-white shadow-xs shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                      {t('modals.industrialAvatarStudio')}</h4>
                    <p className="text-[11px] text-gray-600 dark:text-slate-400">
                      {t('modals.avatarGalleryIntro')}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className="px-3 py-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  {t('modals.backToData')}</button>
              </div>

              {/* Componente AvatarCreator completo */}
              <AvatarCreator
                currentAvatar={avatar}
                userName={nome || currentUser?.nome || 'Operador'}
                userRole={cargo || (currentUser?.funcao === 'ADMIN' ? 'Warehouse Manager' : 'Oficina & Cais')}
                onSelectAvatar={handleSelectIndustrialAvatar}
                onCancel={() => setActiveTab('profile')}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
