const fs = require('fs');
const path = require('path');

// 1. Read existing translations.ts
const filePath = path.join(__dirname, '../src/i18n/translations.ts');
const content = fs.readFileSync(filePath, 'utf8');

// Function to safely extract a language dictionary object from translations.ts
function extractLangDict(langCode) {
  const marker = '  ' + langCode + ': {';
  const startIdx = content.indexOf(marker);
  if (startIdx === -1) return {};
  
  // Find matching closing brace
  let endIdx = -1;
  const nextLangs = ['en', 'es', 'it'].filter(l => l !== langCode);
  for (const nl of nextLangs) {
    const nextIdx = content.indexOf('  ' + nl + ': {', startIdx + marker.length);
    if (nextIdx !== -1 && (endIdx === -1 || nextIdx < endIdx)) {
      endIdx = nextIdx;
    }
  }
  if (endIdx === -1) {
    endIdx = content.lastIndexOf('  },');
  }

  const chunk = content.slice(startIdx + marker.length, endIdx);
  const dict = {};
  const lines = chunk.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("'")) continue;
    const colonIdx = trimmed.indexOf("': '");
    if (colonIdx !== -1) {
      const key = trimmed.slice(1, colonIdx);
      let val = trimmed.slice(colonIdx + 4);
      if (val.endsWith("',")) val = val.slice(0, -2);
      else if (val.endsWith("'")) val = val.slice(0, -1);
      // unescape quotes
      val = val.replace(/\\'/g, "'").replace(/\\\\/g, "\\");
      dict[key] = val;
    }
  }
  return dict;
}

const pt = extractLangDict('pt');
const en = extractLangDict('en');
const es = extractLangDict('es');
const it = extractLangDict('it');

console.log(`Original keys - PT: ${Object.keys(pt).length}, EN: ${Object.keys(en).length}, ES: ${Object.keys(es).length}, IT: ${Object.keys(it).length}`);

// 2. Comprehensive new and audit keys to ensure 100% translation coverage across ALL screens
const newTranslations = {
  // BottomNav
  'bottomNav.home': {
    pt: 'Início',
    en: 'Home',
    es: 'Inicio',
    it: 'Home',
  },
  'bottomNav.stock': {
    pt: 'Stock',
    en: 'Stock',
    es: 'Stock',
    it: 'Stock',
  },
  'bottomNav.entrada': {
    pt: 'Entradas',
    en: 'Inflows',
    es: 'Entradas',
    it: 'Entrate',
  },
  'bottomNav.saida': {
    pt: 'Saídas',
    en: 'Outflows',
    es: 'Salidas',
    it: 'Uscite',
  },
  'bottomNav.rda': {
    pt: 'RDA',
    en: 'RDA',
    es: 'RDA',
    it: 'RDA',
  },
  'bottomNav.search': {
    pt: 'Pesquisa',
    en: 'Search',
    es: 'Buscar',
    it: 'Cerca',
  },
  'bottomNav.reports': {
    pt: 'Relatórios',
    en: 'Reports',
    es: 'Informes',
    it: 'Report',
  },
  'bottomNav.settings': {
    pt: 'Configurações',
    en: 'Settings',
    es: 'Configuración',
    it: 'Impostazioni',
  },

  // Recent Movements
  'recent.title': {
    pt: 'Movimentações Recentes',
    en: 'Recent Movements',
    es: 'Movimientos Recientes',
    it: 'Movimenti Recenti',
  },
  'recent.subtitle': {
    pt: 'Últimas entradas e saídas de material do armazém',
    en: 'Latest material inflows and outflows in warehouse',
    es: 'Últimas entradas y salidas de material del almacén',
    it: 'Ultime entrate e uscite di materiale dal magazzino',
  },
  'recent.entradasTitle': {
    pt: 'Entradas de Hoje',
    en: "Today's Inflows",
    es: 'Entradas de Hoy',
    it: 'Entrate di Oggi',
  },
  'recent.saidasTitle': {
    pt: 'Saídas de Hoje',
    en: "Today's Outflows",
    es: 'Salidas de Hoy',
    it: 'Uscite di Oggi',
  },
  'recent.viewAll': {
    pt: 'Ver Todas',
    en: 'View All',
    es: 'Ver Todas',
    it: 'Visualizza Tutto',
  },
  'recent.noEntradasToday': {
    pt: 'Sem entradas registadas hoje.',
    en: 'No inflows recorded today.',
    es: 'Sin entradas registradas hoy.',
    it: 'Nessuna entrata registrata oggi.',
  },
  'recent.noSaidasToday': {
    pt: 'Sem saídas registadas hoje.',
    en: 'No outflows recorded today.',
    es: 'Sin salidas registradas hoy.',
    it: 'Nessuna uscita registrata oggi.',
  },
  'recent.awaitingSync': {
    pt: 'A aguardar sincronização...',
    en: 'Awaiting sync...',
    es: 'Esperando sincronización...',
    it: 'In attesa di sincronizzazione...',
  },
  'recent.connectSheets': {
    pt: 'Ligue o Google Sheets para sincronizar.',
    en: 'Connect Google Sheets to sync.',
    es: 'Conecte Google Sheets para sincronizar.',
    it: 'Collega Google Sheets per sincronizzare.',
  },
  'recent.noDesc': {
    pt: 'Sem descrição',
    en: 'No description',
    es: 'Sin descripción',
    it: 'Nessuna descrizione',
  },
  'recent.viewAllEntradasFull': {
    pt: 'Ver Histórico Completo de Entradas',
    en: 'View Full Inflow History',
    es: 'Ver Historial Completo de Entradas',
    it: 'Visualizza Storico Completo Entrate',
  },
  'recent.viewAllSaidasFull': {
    pt: 'Ver Histórico Completo de Saídas',
    en: 'View Full Outflow History',
    es: 'Ver Historial Completo de Salidas',
    it: 'Visualizza Storico Completo Uscite',
  },

  // Stock Categorization
  'stockCat.title': {
    pt: 'Categorização de Stock',
    en: 'Stock Categorization',
    es: 'Categorización de Stock',
    it: 'Categorizzazione Stock',
  },
  'stockCat.viewStocks': {
    pt: 'Ver Artigos',
    en: 'View Items',
    es: 'Ver Artículos',
    it: 'Visualizza Articoli',
  },
  'stockCat.items': {
    pt: 'artigos',
    en: 'items',
    es: 'artículos',
    it: 'articoli',
  },

  // Modals & Forms auto lookup
  'entradas.requestorPlaceholder': {
    pt: 'Ex: João Silva, Dept. Técnico...',
    en: 'E.g.: John Doe, Tech Dept...',
    es: 'Ej.: Juan Silva, Dpto. Técnico...',
    it: 'Es.: Giovanni Silva, Rep. Tecnico...',
  },
  'modal.autoLookupTip': {
    pt: 'Dica: Digite o código ou selecione da lista para preenchimento automático.',
    en: 'Tip: Type code or select from list for auto-fill.',
    es: 'Consejo: Escriba el código o seleccione de la lista para auto-completar.',
    it: 'Suggerimento: Digita il codice o seleziona dalla lista per la compilazione automatica.',
  },
  'saidas.selectEquipment': {
    pt: 'Selecionar Equipamento / Frota...',
    en: 'Select Equipment / Fleet...',
    es: 'Seleccionar Equipo / Flota...',
    it: 'Seleziona Attrezzatura / Flotta...',
  },
  'table.crossRef': {
    pt: 'Ref. Cruzada / Part No.',
    en: 'Cross Ref / Part No.',
    es: 'Ref. Cruzada / Part No.',
    it: 'Rif. Incrociato / Part No.',
  },
  'actions.register': {
    pt: 'Registar',
    en: 'Register',
    es: 'Registrar',
    it: 'Registra',
  },

  // Alerts View
  'alerts.subtitle': {
    pt: 'Monitorização em tempo real de artigos em rutura ou com stock crítico',
    en: 'Real-time monitoring of exhausted or critical stock items',
    es: 'Monitoreo en tiempo real de artículos agotados o con stock crítico',
    it: 'Monitoraggio in tempo reale di articoli esauriti o a livello critico',
  },
  'alerts.noCritical': {
    pt: 'Sem alertas críticos de momento. Todos os artigos possuem stock saudável!',
    en: 'No critical alerts at the moment. All items have healthy stock levels!',
    es: '¡Sin alertas críticas en este momento. Todos los artículos tienen stock saludable!',
    it: 'Nessun avviso critico al momento. Tutti gli articoli hanno scorte sane!',
  },
  'alerts.zeroHeader': {
    pt: 'Artigos com Stock Esgotado (Zero)',
    en: 'Out of Stock Items (Zero)',
    es: 'Artículos con Stock Agotado (Cero)',
    it: 'Articoli Esauriti (Zero)',
  },
  'alerts.exhausted': {
    pt: 'Esgotado',
    en: 'Out of Stock',
    es: 'Agotado',
    it: 'Esaurito',
  },
  'alerts.createRDA': {
    pt: 'Criar Requisição RDA',
    en: 'Create Purchase Request (RDA)',
    es: 'Crear Requisición RDA',
    it: 'Crea Richiesta RDA',
  },
  'alerts.lowHeader': {
    pt: 'Artigos Abaixo do Stock Mínimo',
    en: 'Items Below Minimum Stock',
    es: 'Artículos por debajo del Stock Mínimo',
    it: 'Articoli sotto il Livello Minimo',
  },
  'alerts.requestRestock': {
    pt: 'Pedir Reabastecimento',
    en: 'Request Restock',
    es: 'Solicitar Reabastecimiento',
    it: 'Richiedi Rifornimento',
  },

  // Search View
  'search.title': {
    pt: 'Pesquisa Global do Armazém',
    en: 'Global Warehouse Search',
    es: 'Búsqueda Global del Almacén',
    it: 'Ricerca Globale di Magazzino',
  },
  'search.subtitle': {
    pt: 'Pesquise em simultâneo em stocks, entradas, saídas, requisições RDA e frota',
    en: 'Search simultaneously across stock, inflows, outflows, RDA requests and fleet',
    es: 'Busque simultáneamente en stock, entradas, salidas, requisiciones RDA y flota',
    it: 'Cerca simultaneamente tra scorte, entrate, uscite, richieste RDA e flotta',
  },
  'search.placeholder': {
    pt: 'Pesquise por código, descrição, fornecedor, requisitante ou equipamento...',
    en: 'Search by code, description, supplier, requester or equipment...',
    es: 'Buscar por código, descripción, proveedor, solicitante o equipo...',
    it: 'Cerca per codice, descrizione, fornitore, richiedente o attrezzatura...',
  },
  'search.foundPrefix': {
    pt: 'Encontrados',
    en: 'Found',
    es: 'Encontrados',
    it: 'Trovati',
  },
  'search.foundSuffix': {
    pt: 'resultados para a sua pesquisa',
    en: 'results for your search',
    es: 'resultados para su búsqueda',
    it: 'risultati per la tua ricerca',
  },
  'search.typeTerm': {
    pt: 'Digite um termo para pesquisar',
    en: 'Type a term to search',
    es: 'Escriba un término para buscar',
    it: 'Digita un termine da cercare',
  },
  'search.typeTermDesc': {
    pt: 'Pesquise códigos de material, nomes, marcas, fornecedores ou números de RDA em todo o armazém.',
    en: 'Search material codes, names, brands, suppliers or RDA numbers across the whole warehouse.',
    es: 'Busque códigos de material, nombres, marcas, proveedores o números RDA en todo el almacén.',
    it: 'Cerca codici materiale, nomi, marche, fornitori o numeri RDA in tutto il magazzino.',
  },
  'search.materialEntries': {
    pt: 'Entradas de Material',
    en: 'Material Inflows',
    es: 'Entradas de Material',
    it: 'Entrate di Materiale',
  },
  'search.materialOutputs': {
    pt: 'Saídas de Material',
    en: 'Material Outflows',
    es: 'Salidas de Material',
    it: 'Uscite di Materiale',
  },
  'search.fleetEquipment': {
    pt: 'Frota & Equipamentos',
    en: 'Fleet & Equipment',
    es: 'Flota y Equipos',
    it: 'Flotta & Attrezzature',
  },

  // Login View
  'login.errorUsername': {
    pt: 'Por favor, insira o seu nome de utilizador.',
    en: 'Please enter your username.',
    es: 'Por favor, introduzca su nombre de usuario.',
    it: 'Inserisci il tuo nome utente.',
  },
  'login.errorPassword': {
    pt: 'Por favor, insira a sua palavra-passe.',
    en: 'Please enter your password.',
    es: 'Por favor, introduzca su contraseña.',
    it: 'Inserisci la tua password.',
  },
  'login.invalidCredentials': {
    pt: 'Utilizador ou palavra-passe incorretos.',
    en: 'Incorrect username or password.',
    es: 'Usuario o contraseña incorrectos.',
    it: 'Nome utente o password errati.',
  },
  'login.accessTitle': {
    pt: 'Acesso Restrito ao Armazém',
    en: 'Restricted Warehouse Access',
    es: 'Acceso Restringido al Almacén',
    it: 'Accesso Riservato al Magazzino',
  },
  'login.accessSubtitle': {
    pt: 'Inicie sessão com as suas credenciais autorizadas.',
    en: 'Sign in with your authorized credentials.',
    es: 'Inicie sesión con sus credenciales autorizadas.',
    it: 'Accedi con le tue credenziali autorizzate.',
  },

  'modal.entradaSubtitle': {
    pt: 'Adicionar novo lote de material recebido ao stock do armazém',
    en: 'Add new batch of received material to warehouse stock',
    es: 'Añadir nuevo lote de material recibido al stock del almacén',
    it: 'Aggiungi nuovo lotto di materiale ricevuto allo stock di magazzino',
  },
  'modal.saidaSubtitle': {
    pt: 'Registar saída de material para obra, equipa ou destino',
    en: 'Record material outflow for site, team or destination',
    es: 'Registrar salida de material para obra, equipo o destino',
    it: 'Registra uscita materiale per cantiere, squadra o destinazione',
  },
  'modal.rdaSubtitle': {
    pt: 'Criar pedido oficial de material ou compra (RDA)',
    en: 'Create official material or purchase requisition (RDA)',
    es: 'Crear solicitud oficial de material o compra (RDA)',
    it: 'Crea richiesta ufficiale di materiale o acquisto (RDA)',
  },
  'common.general': {
    pt: 'Geral',
    en: 'General',
    es: 'General',
    it: 'Generale',
  },
  'rda.statusPending': {
    pt: 'Pendente',
    en: 'Pending',
    es: 'Pendiente',
    it: 'In Sospeso',
  },
  'settings.autoSchedule': {
    pt: 'Agendamento Automático',
    en: 'Automatic Scheduling',
    es: 'Programación Automática',
    it: 'Pianificazione Automatica',
  },
  'settings.activeSchedule': {
    pt: 'Ativo em Segundo Plano',
    en: 'Active in Background',
    es: 'Activo en Segundo Plano',
    it: 'Attivo in Background',
  },
  'settings.pausedSchedule': {
    pt: 'Agendamento Desativado',
    en: 'Scheduling Paused',
    es: 'Programación Desactivada',
    it: 'Pianificazione Disattivata',
  },
  'settings.scheduleFrequency': {
    pt: 'Frequência da Rotina',
    en: 'Routine Frequency',
    es: 'Frecuencia de la Rutina',
    it: 'Frequenza Routine',
  },
  'settings.lastBackup': {
    pt: 'Último Backup Efetuado',
    en: 'Last Backup Performed',
    es: 'Último Backup Realizado',
    it: 'Ultimo Backup Eseguito',
  },
  'settings.copiesOnServer': {
    pt: 'Cópias no Servidor',
    en: 'Copies on Server',
    es: 'Copias en Servidor',
    it: 'Copie sul Server',
  },
  'settings.backupHistory': {
    pt: 'Histórico de Cópias de Segurança no Servidor',
    en: 'Server Backup History',
    es: 'Historial de Copias de Seguridad en Servidor',
    it: 'Cronologia Backup sul Server',
  },
  'settings.restore': {
    pt: 'Restaurar',
    en: 'Restore',
    es: 'Restaurar',
    it: 'Ripristina',
  },
  'settings.restoring': {
    pt: 'A Restaurar...',
    en: 'Restoring...',
    es: 'Restaurando...',
    it: 'Ripristino...',
  },
  'settings.noBackups': {
    pt: 'Nenhuma cópia de segurança registada no servidor.',
    en: 'No backup records found on server.',
    es: 'Ninguna copia de seguridad registrada en el servidor.',
    it: 'Nessun backup registrato sul server.',
  },
  'settings.noPendingOperations': {
    pt: 'Nenhuma operação pendente. Todas as entradas e saídas estão sincronizadas com o Google Sheets.',
    en: 'No pending operations. All inflows and outflows are synced with Google Sheets.',
    es: 'Ninguna operación pendiente. Todas las entradas y salidas están sincronizadas con Google Sheets.',
    it: 'Nessuna operazione in sospeso. Tutte le entrate e uscite sono sincronizzate con Google Sheets.',
  },
  'settings.processQueueNow': {
    pt: 'Processar Fila Agora',
    en: 'Process Queue Now',
    es: 'Procesar Cola Ahora',
    it: 'Elabora Coda Ora',
  },
  'settings.processingQueue': {
    pt: 'A sincronizar fila...',
    en: 'Syncing queue...',
    es: 'Sincronizando cola...',
    it: 'Sincronizzazione coda...',
  },
  'settings.clearQueueConfirm': {
    pt: 'Tem a certeza que deseja limpar toda a fila de sincronização offline? Os registos pendentes serão descartados.',
    en: 'Are you sure you want to clear the offline sync queue? Pending records will be discarded.',
    es: '¿Está seguro de que desea limpiar toda la cola de sincronización offline? Se descartarán los registros pendientes.',
    it: 'Sei sicuro di voler svuotare tutta la coda di sincronizzazione offline? I record in sospeso verranno eliminati.',
  },
  'settings.stockItems': {
    pt: 'Artigos em Stock',
    en: 'Items in Stock',
    es: 'Artículos en Stock',
    it: 'Articoli in Stock',
  },
  'settings.localEntries': {
    pt: 'Entradas Locais',
    en: 'Local Inflows',
    es: 'Entradas Locales',
    it: 'Entrate Locali',
  },
  'settings.localOutputs': {
    pt: 'Saídas Locais',
    en: 'Local Outflows',
    es: 'Salidas Locales',
    it: 'Uscite Locali',
  },
  'settings.rdaRequests': {
    pt: 'Requisições RDA',
    en: 'RDA Requests',
    es: 'Requisiciones RDA',
    it: 'Richieste RDA',
  },
  'modal.restrictedAccess': {
    pt: 'Acesso Restrito',
    en: 'Restricted Access',
    es: 'Acceso Restringido',
    it: 'Accesso Riservato',
  },
  'modal.entrySuccess': {
    pt: 'Entrada Gravada com Sucesso!',
    en: 'Inflow Recorded Successfully!',
    es: '¡Entrada Guardada con Éxito!',
    it: 'Entrata Registrata con Successo!',
  },
  'modal.entrySaved': {
    pt: 'A entrada de material foi registada e atualizada no ficheiro permanente de stock.',
    en: 'Material inflow recorded and updated in permanent stock file.',
    es: 'La entrada de material fue registrada y actualizada en el archivo permanente de stock.',
    it: 'L entrata di materiale è stata registrata e aggiornata nel file permanente di magazzino.',
  },
  'modal.outputSuccess': {
    pt: 'Saída Registada com Sucesso!',
    en: 'Outflow Recorded Successfully!',
    es: '¡Salida Registrada con Éxito!',
    it: 'Uscita Registrata con Successo!',
  },
  'modal.outputSaved': {
    pt: 'A saída foi devidamente gravada no ficheiro principal permanente.',
    en: 'Outflow was successfully recorded in permanent master file.',
    es: 'La salida fue debidamente guardada en el archivo maestro permanente.',
    it: 'L uscita è stata registrata nel file master permanente.',
  },
  'modal.rdaSuccess': {
    pt: 'RDA Criada com Sucesso!',
    en: 'RDA Created Successfully!',
    es: '¡RDA Creada con Éxito!',
    it: 'RDA Creata con Successo!',
  },
  'modal.rdaSaved': {
    pt: 'A requisição de material/compra foi registada com sucesso.',
    en: 'Purchase requisition was successfully registered.',
    es: 'La solicitud de material/compra fue registrada con éxito.',
    it: 'La richiesta di materiale/acquisto è stata registrata con successo.',
  },
  'topbar.logout': {
    pt: 'Terminar Sessão (Sair)',
    en: 'Sign Out (Logout)',
    es: 'Cerrar Sesión (Salir)',
    it: 'Disconnetti (Esci)',
  },
  'common.new': {
    pt: 'Novo',
    en: 'New',
    es: 'Nuevo',
    it: 'Nuovo',
  },
  'status.pending': {
    pt: 'Pendente',
    en: 'Pending',
    es: 'Pendiente',
    it: 'In Sospeso',
  },
  'common.of': {
    pt: 'de',
    en: 'of',
    es: 'de',
    it: 'di',
  },
  'table.type': {
    pt: 'Tipo',
    en: 'Type',
    es: 'Tipo',
    it: 'Tipo',
  },
  'reports.totalMovements': {
    pt: 'Total de Movimentos',
    en: 'Total Movements',
    es: 'Total de Movimientos',
    it: 'Totale Movimenti',
  },
  'excel.size': {
    pt: 'Tamanho',
    en: 'Size',
    es: 'Tamaño',
    it: 'Dimensione',
  },
  'excel.title': {
    pt: 'Importação Excel',
    en: 'Excel Import',
    es: 'Importación Excel',
    it: 'Importazione Excel',
  },
  'common.showing': {
    pt: 'A mostrar',
    en: 'Showing',
    es: 'Mostrando',
    it: 'Mostrando',
  },
  // Reports View
  'reports.totalValMzn': {
    pt: 'Valor Total em Meticais (MZN)',
    en: 'Total Value in Meticais (MZN)',
    es: 'Valor Total en Meticales (MZN)',
    it: 'Valore Totale in Meticais (MZN)',
  },
  'reports.totalValEur': {
    pt: 'Valor Estimado em Euros (EUR)',
    en: 'Estimated Value in Euros (EUR)',
    es: 'Valor Estimado en Euros (EUR)',
    it: 'Valore Stimato in Euro (EUR)',
  },
  'reports.totalValEurDesc': {
    pt: 'Conversão à taxa oficial de referência do projeto',
    en: 'Converted at official project reference exchange rate',
    es: 'Conversión a la tasa oficial de referencia del proyecto',
    it: 'Conversione al tasso ufficiale di cambio del progetto',
  },
  'reports.totalEntradas': {
    pt: 'Total de Entradas no Período',
    en: 'Total Inflows in Period',
    es: 'Total de Entradas en el Período',
    it: 'Totale Entrate nel Periodo',
  },
  'reports.totalSaidas': {
    pt: 'Total de Saídas no Período',
    en: 'Total Outflows in Period',
    es: 'Total de Salidas en el Período',
    it: 'Totale Uscite nel Periodo',
  },
  'reports.rdaStatusDist': {
    pt: 'Distribuição de Estados RDA',
    en: 'RDA Status Distribution',
    es: 'Distribución de Estados RDA',
    it: 'Distribuzione Stati RDA',
  },
  'reports.waitingPO': {
    pt: 'Aguardando PO / Compra',
    en: 'Awaiting PO / Purchase',
    es: 'Esperando PO / Compra',
    it: 'In Attesa di PO / Acquisto',
  },

  // Theme Toggle
  'theme.day': {
    pt: 'Dia',
    en: 'Day',
    es: 'Día',
    it: 'Giorno',
  },
  'theme.night': {
    pt: 'Noite',
    en: 'Night',
    es: 'Noche',
    it: 'Notte',
  },
  'theme.dayMode': {
    pt: 'Modo Dia',
    en: 'Day Mode',
    es: 'Modo Día',
    it: 'Modalità Giorno',
  },
  'theme.nightMode': {
    pt: 'Modo Noite',
    en: 'Night Mode',
    es: 'Modo Noche',
    it: 'Modalità Notte',
  },
  'theme.active': {
    pt: 'Ativo',
    en: 'Active',
    es: 'Activo',
    it: 'Attivo',
  },
  'theme.light': {
    pt: 'Claro',
    en: 'Light',
    es: 'Claro',
    it: 'Chiaro',
  },
  'theme.darkSoftBlue': {
    pt: 'Azul Escuro Suave',
    en: 'Soft Dark Blue',
    es: 'Azul Oscuro Suave',
    it: 'Blu Scuro Morbido',
  },
  'theme.dayDesc': {
    pt: 'Fundo claro de alto contraste, ideal para armazém sob luz natural e relatórios.',
    en: 'High-contrast light background, ideal for natural warehouse lighting and reporting.',
    es: 'Fondo claro de alto contraste, ideal para almacén bajo luz natural e informes.',
    it: 'Sfondo chiaro ad alto contrasto, ideale per magazzino alla luce naturale e report.',
  },
  'theme.nightDesc': {
    pt: 'Fundo azul escuro suave e elegante, repousante para a visão e com máxima legibilidade.',
    en: 'Elegant soft dark blue background, easy on the eyes with maximum readability.',
    es: 'Fondo azul oscuro suave y elegante, descansado para la vista y con máxima legibilidad.',
    it: 'Sfondo blu scuro morbido ed elegante, riposante per la vista e con massima leggibilità.',
  },
  'theme.switchToDay': {
    pt: 'Mudar para Modo Dia (Fundo Claro)',
    en: 'Switch to Day Mode (Light Background)',
    es: 'Cambiar a Modo Día (Fondo Claro)',
    it: 'Passa alla Modalità Giorno (Sfondo Chiaro)',
  },
  'theme.switchToNight': {
    pt: 'Mudar para Modo Noite (Fundo Escuro)',
    en: 'Switch to Night Mode (Dark Background)',
    es: 'Cambiar a Modo Noche (Fondo Oscuro)',
    it: 'Passa alla Modalità Notte (Sfondo Scuro)',
  },
  'theme.appearanceTitle': {
    pt: 'Aparência Visual: Modo Dia ou Modo Noite',
    en: 'Visual Appearance: Day or Night Mode',
    es: 'Apariencia Visual: Modo Día o Modo Noche',
    it: 'Aspetto Visivo: Modalità Giorno o Notte',
  },
  'theme.nightModeBadge': {
    pt: 'Modo Noturno',
    en: 'Night Mode',
    es: 'Modo Nocturno',
    it: 'Modalità Notte',
  },
  'theme.appearanceDesc': {
    pt: 'Escolha o tema que melhor se adapta à luminosidade do seu ambiente de trabalho ou telemóvel.',
    en: 'Choose the theme that best matches your workplace lighting or mobile device.',
    es: 'Elija el tema que mejor se adapte a la iluminación de su entorno o móvil.',
    it: "Scegli il tema che meglio si adatta all'illuminazione dell'ambiente di lavoro o smartphone.",
  },

  // Toast
  'toast.completed': {
    pt: 'Concluído',
    en: 'Completed',
    es: 'Completado',
    it: 'Completato',
  },
  'toast.attention': {
    pt: 'Atenção',
    en: 'Attention',
    es: 'Atención',
    it: 'Attenzione',
  },
  'toast.warning': {
    pt: 'Aviso',
    en: 'Warning',
    es: 'Aviso',
    it: 'Avviso',
  },
  'toast.closeNotification': {
    pt: 'Fechar notificação',
    en: 'Close notification',
    es: 'Cerrar notificación',
    it: 'Chiudi notifica',
  },
  'toast.closeNow': {
    pt: 'Fechar agora',
    en: 'Close now',
    es: 'Cerrar ahora',
    it: 'Chiudi ora',
  },

  // Offline Queue
  'offline.queueTitle': {
    pt: 'Fila de Sincronização Offline',
    en: 'Offline Sync Queue',
    es: 'Cola de Sincronización Offline',
    it: 'Coda di Sincronizzazione Offline',
  },
  'offline.pendingRecord': {
    pt: 'registo pendente',
    en: 'pending record',
    es: 'registro pendiente',
    it: 'record in sospeso',
  },
  'offline.pendingRecords': {
    pt: 'registos pendentes',
    en: 'pending records',
    es: 'registros pendientes',
    it: 'record in sospeso',
  },
  'offline.onlineBatch': {
    pt: 'Online • Lote (Batch) ativo',
    en: 'Online • Batching active',
    es: 'En línea • Lote (Batch) activo',
    it: 'Online • Batch attivo',
  },
  'offline.offlineSaved': {
    pt: 'Sem conexão • Guardado localmente',
    en: 'No connection • Saved locally',
    es: 'Sin conexión • Guardado localmente',
    it: 'Nessuna connessione • Salvato localmente',
  },
  'offline.onlineDesc': {
    pt: 'Conexão ativa: os registos serão agrupados e enviados em lote (batching) com proteção anti-duplicação.',
    en: 'Active connection: records will be grouped and sent in batch with anti-duplication protection.',
    es: 'Conexión activa: los registros se agruparán y enviarán en lote (batch) con protección anti-duplicación.',
    it: 'Connessione attiva: i record verranno raggruppati e inviati in batch con protezione anti-duplicazione.',
  },
  'offline.offlineDesc': {
    pt: 'As operações foram guardadas no dispositivo e serão enviadas num único lote rápido assim que a conexão voltar.',
    en: 'Operations were saved to device and will be sent in a single fast batch as soon as connection is restored.',
    es: 'Las operaciones se guardaron en el dispositivo y se enviarán en un único lote rápido en cuanto vuelva la conexión.',
    it: 'Le operazioni sono state salvate sul dispositivo e verranno inviate in un unico batch veloce appena torna la connessione.',
  },
  'offline.syncBatchBtn': {
    pt: 'Sincronizar em Lote',
    en: 'Batch Sync Now',
    es: 'Sincronizar en Lote',
    it: 'Sincronizza in Batch',
  },
  'offline.syncingBatch': {
    pt: 'A enviar em lote...',
    en: 'Sending batch...',
    es: 'Enviando en lote...',
    it: 'Invio in batch...',
  },
  'offline.viewQueue': {
    pt: 'Ver Fila',
    en: 'View Queue',
    es: 'Ver Cola',
    it: 'Vedi Coda',
  },
  'offline.collapseQueue': {
    pt: 'Recolher',
    en: 'Collapse',
    es: 'Contraer',
    it: 'Comprimi',
  },
  'offline.pendingInLocal': {
    pt: 'Operações pendentes na memória local:',
    en: 'Pending operations in local memory:',
    es: 'Operaciones pendientes en la memoria local:',
    it: 'Operazioni in sospeso nella memoria locale:',
  },
  'offline.clearQueue': {
    pt: 'Limpar Fila',
    en: 'Clear Queue',
    es: 'Limpiar Cola',
    it: 'Svuota Coda',
  },
  'offline.clearConfirm': {
    pt: 'Tem a certeza que deseja cancelar e descartar todos os registos pendentes da fila?',
    en: 'Are you sure you want to cancel and discard all pending queue records?',
    es: '¿Está seguro de que desea cancelar y descartar todos los registros pendientes de la cola?',
    it: 'Sei sicuro di voler annullare ed eliminare tutti i record in sospeso dalla coda?',
  },
  'offline.failedRetry': {
    pt: 'Falha (tentará novamente)',
    en: 'Failed (will retry)',
    es: 'Falló (reintentará)',
    it: 'Fallito (riproverà)',
  },
  'offline.pending': {
    pt: 'Pendente',
    en: 'Pending',
    es: 'Pendiente',
    it: 'In Sospeso',
  },
  'offline.removeRecord': {
    pt: 'Remover este registo da fila',
    en: 'Remove this record from queue',
    es: 'Eliminar este registro de la cola',
    it: 'Rimuovi questo record dalla coda',
  },

  // Settings Cards
  'settings.fixedDbTitle': {
    pt: 'Ficheiro Fixo do Armazém (Base Mestre Permanente)',
    en: 'Permanent Warehouse Master File',
    es: 'Archivo Fijo del Almacén (Base Maestra Permanente)',
    it: 'File Permanente del Magazzino (Base Master)',
  },
  'settings.fixedDbActive': {
    pt: 'FIXO & ATIVO',
    en: 'FIXED & ACTIVE',
    es: 'FIJO Y ACTIVO',
    it: 'FISSO E ATTIVO',
  },
  'settings.fixedDbInUse': {
    pt: 'Ficheiro em uso:',
    en: 'File in use:',
    es: 'Archivo en uso:',
    it: 'File in uso:',
  },
  'settings.noFixedDb': {
    pt: 'Nenhum ficheiro fixado ainda. Carregue o ficheiro Excel do armazém para fixar permanentemente.',
    en: 'No file fixed yet. Upload warehouse Excel file to fix permanently.',
    es: 'Ningún archivo fijado aún. Cargue el archivo Excel del almacén para fijarlo permanentemente.',
    it: 'Nessun file fissato. Carica il file Excel del magazzino per fissarlo in modo permanente.',
  },
  'settings.updateNow': {
    pt: '⚡ Atualizar Ficheiro Agora',
    en: '⚡ Update File Now',
    es: '⚡ Actualizar Archivo Ahora',
    it: '⚡ Aggiorna File Ora',
  },
  'settings.updateServerData': {
    pt: 'Atualizar Dados do Servidor',
    en: 'Update Server Data',
    es: 'Actualizar Datos del Servidor',
    it: 'Aggiorna Dati del Server',
  },
  'settings.updating': {
    pt: 'A atualizar...',
    en: 'Updating...',
    es: 'Actualizando...',
    it: 'Aggiornamento...',
  },
  'settings.uploadExcelBtn': {
    pt: 'Carregar / Substituir Ficheiro Excel',
    en: 'Upload / Replace Excel File',
    es: 'Cargar / Reemplazar Archivo Excel',
    it: 'Carica / Sostituisci File Excel',
  },
  'settings.exportExcelBtn': {
    pt: 'Exportar (.xlsx)',
    en: 'Export (.xlsx)',
    es: 'Exportar (.xlsx)',
    it: 'Esporta (.xlsx)',
  },
  'settings.updateAvailableMsg': {
    pt: 'Uma versão mais recente melhorada pelo Warehouse Manager está pronta no servidor.',
    en: 'A newer version improved by the Warehouse Manager is ready on the server.',
    es: 'Una versión más reciente mejorada por el Warehouse Manager está lista en el servidor.',
    it: 'Una versione più recente migliorata dal Warehouse Manager è pronta sul server.',
  },
  'settings.excelCardTitle': {
    pt: 'Carregar ou Sincronizar Ficheiro Excel (.xlsx / .xls)',
    en: 'Upload or Sync Excel File (.xlsx / .xls)',
    es: 'Cargar o Sincronizar Archivo Excel (.xlsx / .xls)',
    it: 'Carica o Sincronizza File Excel (.xlsx / .xls)',
  },
  'settings.excelCardSubtitle': {
    pt: 'Extrai automaticamente informações dos diversos livros/folhas (STOCKS, ENTRADAS, SAÍDAS, RDA, FROTA) de um único ficheiro',
    en: 'Automatically extracts data from multiple sheets (STOCKS, ENTRADAS, SAIDA, RDA, FLEET) from a single file',
    es: 'Extrae automáticamente información de múltiples hojas (STOCKS, ENTRADAS, SALIDA, RDA, FLOTA) de un solo archivo',
    it: 'Estrae automaticamente informazioni da più fogli (STOCKS, ENTRATE, USCITE, RDA, FLOTTA) da un unico file',
  },
  'settings.multiBooks': {
    pt: 'Multi-Livros',
    en: 'Multi-Sheets',
    es: 'Multi-Hojas',
    it: 'Multi-Fogli',
  },
  'settings.excelCardDesc': {
    pt: 'Se preferir trabalhar diretamente com ficheiros Excel locais sem passar pela Web App do Google, pode carregar o ficheiro da sua folha de cálculo diretamente. O sistema lê todas as abas simultaneamente e atualiza o stock instantaneamente.',
    en: 'If you prefer working directly with local Excel files without Google Web App, upload your spreadsheet file directly. The system reads all sheets simultaneously and updates stock immediately.',
    es: 'Si prefiere trabajar directamente con archivos Excel locales sin pasar por la Web App de Google, puede cargar el archivo directamente. El sistema lee todas las hojas simultáneamente y actualiza el stock al instante.',
    it: 'Se preferisci lavorare direttamente con file Excel locali senza passare dalla Web App di Google, puoi caricare il file direttamente. Il sistema legge tutti i fogli simultaneamente e aggiorna le scorte all istante.',
  },
  'settings.rbacTitle': {
    pt: 'Controle de Acesso por Perfil (RBAC)',
    en: 'Role-Based Access Control (RBAC)',
    es: 'Control de Acceso por Rol (RBAC)',
    it: 'Controllo di Accesso per Ruoli (RBAC)',
  },
  'settings.rbacSubtitle': {
    pt: 'Estrutura de permissões conforme definido para a operação de armazém Pemba',
    en: 'Permission structure defined for Pemba warehouse operations',
    es: 'Estructura de permisos definida para la operación del almacén de Pemba',
    it: 'Struttura di permessi definita per le operazioni del magazzino di Pemba',
  },
  'settings.rbacAdminDesc': {
    pt: 'Acesso irrestrito: cadastrar, editar, excluir, aprovar novos utilizadores e configurar conexão Google Sheets.',
    en: 'Unrestricted access: create, edit, delete, approve new users and configure Google Sheets connection.',
    es: 'Acceso sin restricciones: registrar, editar, eliminar, aprobar nuevos usuarios y configurar conexión Google Sheets.',
    it: 'Accesso senza restrizioni: creare, modificare, eliminare, approvare nuovi utenti e configurare la connessione a Google Sheets.',
  },
  'settings.rbacSupervisorDesc': {
    pt: 'Aprovação e fiscalização: verificar entradas, emitir relatórios e supervisionar requisições RDA.',
    en: 'Approval and oversight: verify inflows, generate reports and oversee purchase requests (RDA).',
    es: 'Aprobación y supervisión: verificar entradas, generar informes y supervisar requisiciones RDA.',
    it: 'Approvazione e supervisione: verificare entrate, generare report e supervisionare richieste RDA.',
  },
  'settings.rbacOperatorDesc': {
    pt: 'Operações de chão de armazém: registar entradas, saídas e consultar inventário.',
    en: 'Warehouse floor operations: record inflows, outflows and consult inventory.',
    es: 'Operaciones de almacén: registrar entradas, salidas y consultar inventario.',
    it: 'Operazioni di magazzino: registrare entrate, uscite e consultare inventario.',
  },
  'settings.offlineQueueCardTitle': {
    pt: 'Fila de Sincronização Offline (Operações Pendentes)',
    en: 'Offline Sync Queue (Pending Operations)',
    es: 'Cola de Sincronización Offline (Operaciones Pendientes)',
    it: 'Coda di Sincronizzazione Offline (Operazioni in Sospeso)',
  },
  'settings.offlineQueueCardSubtitle': {
    pt: 'Entradas, saídas e atualizações criadas sem internet aguardando envio para o Google Sheets',
    en: 'Inflows, outflows and updates created without internet awaiting dispatch to Google Sheets',
    es: 'Entradas, salidas y actualizaciones creadas sin internet esperando envío a Google Sheets',
    it: 'Entrate, uscite e aggiornamenti creati senza internet in attesa di invio a Google Sheets',
  },
  'settings.indexedDbTitle': {
    pt: 'Persistência Local Extra (IndexedDB)',
    en: 'Extra Local Persistence (IndexedDB)',
    es: 'Persistencia Local Extra (IndexedDB)',
    it: 'Persistenza Locale Extra (IndexedDB)',
  },
  'settings.indexedDbSubtitle': {
    pt: 'Camada de armazenamento de alta capacidade que protege os dados offline sem depender de chamadas externas ou limites de 5MB.',
    en: 'High-capacity storage layer that protects data offline without relying on external calls or 5MB limits.',
    es: 'Capa de almacenamiento de alta capacidad que protege los datos sin conexión sin depender de llamadas externas ni límites de 5MB.',
    it: 'Livello di archiviazione ad alta capacità che protegge i dati offline senza dipendere da chiamate esterne o limiti di 5MB.',
  },
  'settings.activeUnlimited': {
    pt: 'Ativo & Ilimitado',
    en: 'Active & Unlimited',
    es: 'Activo e Ilimitado',
    it: 'Attivo e Illimitato',
  },
  'settings.saveToIndexedDb': {
    pt: 'Gravar Cópia Local no IndexedDB',
    en: 'Save Local Copy to IndexedDB',
    es: 'Guardar Copia Local en IndexedDB',
    it: 'Salva Copia Locale in IndexedDB',
  },
  'settings.saving': {
    pt: 'A gravar...',
    en: 'Saving...',
    es: 'Guardando...',
    it: 'Salvataggio...',
  },
  'settings.serverBackupTitle': {
    pt: 'Cópia de Segurança Agendada no Servidor (Backup Extra)',
    en: 'Scheduled Server Backup (Extra Safeguard)',
    es: 'Copia de Seguridad Programada en Servidor (Backup Extra)',
    it: 'Backup Programmato sul Server (Sicurezza Extra)',
  },
  'settings.isolatedFromSheets': {
    pt: 'Isolado do Google Sheets',
    en: 'Isolated from Google Sheets',
    es: 'Aislado de Google Sheets',
    it: 'Isolato da Google Sheets',
  },
  'settings.serverBackupDesc': {
    pt: 'Cria e mantém snapshots periódicos e imutáveis da base de dados local no disco permanente do servidor Express, garantindo uma cópia de segurança extra fora da sincronização principal do Google Sheets.',
    en: 'Creates and maintains periodic, immutable snapshots of the local database on Express server persistent disk, providing an extra safety backup independent of Google Sheets.',
    es: 'Crea y mantiene instantáneas periódicas e inmutables de la base de datos local en el disco persistente del servidor Express, garantizando una copia de seguridad extra fuera de Google Sheets.',
    it: 'Crea e mantiene snapshot periodici e immutabili del database locale sul disco persistente del server Express, garantendo un backup di sicurezza extra.',
  },
  'settings.createBackupBtn': {
    pt: 'Criar Cópia de Segurança no Servidor',
    en: 'Create Server Backup Now',
    es: 'Crear Copia de Seguridad en Servidor',
    it: 'Crea Backup sul Server Ora',
  },
  'settings.creatingBackup': {
    pt: 'A criar cópia...',
    en: 'Creating backup...',
    es: 'Creando copia...',
    it: 'Creazione backup...',
  },
  'settings.cacheTitle': {
    pt: 'Armazenamento Local & Cache Offline',
    en: 'Local Storage & Offline Cache',
    es: 'Almacenamiento Local y Caché Offline',
    it: 'Archiviazione Locale & Cache Offline',
  },
  'settings.cacheDesc': {
    pt: 'Os dados do Google Sheets são armazenados em cache seguro no navegador para funcionamento offline contínuo (PWA).',
    en: 'Google Sheets data is stored in secure browser cache for continuous offline operation (PWA).',
    es: 'Los datos de Google Sheets se almacenan en caché segura en el navegador para funcionamiento offline continuo (PWA).',
    it: 'I dati di Google Sheets sono memorizzati nella cache sicura del browser per il funzionamento offline continuo (PWA).',
  },
  'settings.clearCacheBtn': {
    pt: 'Limpar Cache Local (Reiniciar em Branco)',
    en: 'Clear Local Cache (Reset to Blank)',
    es: 'Limpiar Caché Local (Reiniciar en Blanco)',
    it: 'Cancella Cache Locale (Reimposta a Vuoto)',
  },
  'settings.restrictedAdmin': {
    pt: 'Operações de limpeza e restauração de dados restritas ao Warehouse Manager.',
    en: 'Data cleaning and restoration operations restricted to Warehouse Manager.',
    es: 'Operaciones de limpieza y restauración restringidas al Warehouse Manager.',
    it: 'Operazioni di pulizia e ripristino dati riservate al Warehouse Manager.',
  },
  'settings.copyCode': {
    pt: 'Copiar Código Apps Script',
    en: 'Copy Apps Script Code',
    es: 'Copiar Código Apps Script',
    it: 'Copia Codice Apps Script',
  },
  'settings.codeCopied': {
    pt: 'Código Copiado!',
    en: 'Code Copied!',
    es: '¡Código Copiado!',
    it: 'Codice Copiato!',
  },
  'settings.batchVersion': {
    pt: 'Versão 2.6: Suporte a Sincronização em Lote (Batching) e Proteção Anti-Duplicação',
    en: 'Version 2.6: Batch Synchronization Support & Anti-Duplication Protection',
    es: 'Versión 2.6: Soporte para Sincronización en Lote (Batching) y Protección Anti-Duplicación',
    it: 'Versione 2.6: Supporto Sincronizzazione in Batch e Protezione Anti-Duplicazione',
  },

  // User Operations Modal
  'userModal.title': {
    pt: 'Registo de Atividades & Operações de Utilizador',
    en: 'User Activity & Operations Log',
    es: 'Registro de Actividades y Operaciones de Usuario',
    it: 'Registro Attività & Operazioni Utente',
  },
  'userModal.allOperations': {
    pt: 'Todas as Operações',
    en: 'All Operations',
    es: 'Todas las Operaciones',
    it: 'Tutte le Operazioni',
  },
  'userModal.entries': {
    pt: 'Entradas de Stock',
    en: 'Stock Inflows',
    es: 'Entradas de Stock',
    it: 'Entrate di Stock',
  },
  'userModal.outputs': {
    pt: 'Saídas de Stock',
    en: 'Stock Outflows',
    es: 'Salidas de Stock',
    it: 'Uscite di Stock',
  },
  'userModal.rdaReq': {
    pt: 'Requisições RDA',
    en: 'RDA Requests',
    es: 'Requisiciones RDA',
    it: 'Richieste RDA',
  },
  'userModal.logins': {
    pt: 'Inícios de Sessão',
    en: 'Logins',
    es: 'Inicios de Sesión',
    it: 'Accessi',
  },
  'userModal.adminActions': {
    pt: 'Ações Administrativas',
    en: 'Administrative Actions',
    es: 'Acciones Administrativas',
    it: 'Azioni Amministrative',
  },
  'userModal.searchPlaceholder': {
    pt: 'Pesquisar por descrição, artigo, requisição...',
    en: 'Search by description, item, request...',
    es: 'Buscar por descripción, artículo, requisición...',
    it: 'Cerca per descrizione, articolo, richiesta...',
  },
  'userModal.noRecords': {
    pt: 'Nenhum registo encontrado para este utilizador com os filtros atuais.',
    en: 'No records found for this user with current filters.',
    es: 'No se encontraron registros para este usuario con los filtros actuales.',
    it: 'Nessun record trovato per questo utente con i filtri attuali.',
  },
  'userModal.export': {
    pt: 'Exportar Histórico (.xlsx)',
    en: 'Export History (.xlsx)',
    es: 'Exportar Historial (.xlsx)',
    it: 'Esporta Storico (.xlsx)',
  },
  'userModal.dateCol': {
    pt: 'Data e Hora',
    en: 'Date and Time',
    es: 'Fecha y Hora',
    it: 'Data e Ora',
  },
  'userModal.actionCol': {
    pt: 'Tipo de Ação',
    en: 'Action Type',
    es: 'Tipo de Acción',
    it: 'Tipo di Azione',
  },
  'userModal.detailsCol': {
    pt: 'Detalhes da Operação',
    en: 'Operation Details',
    es: 'Detalles de la Operación',
    it: 'Dettagli Operazione',
  },
  'sidebar.quickEntrada': {
    pt: '+ Entrar',
    en: '+ Inflow',
    es: '+ Entrada',
    it: '+ Entrata',
  },
  'sidebar.quickSaida': {
    pt: '- Sair',
    en: '- Outflow',
    es: '- Salida',
    it: '- Uscita',
  },
  'sidebar.sheetsOk': {
    pt: 'Google Sheets OK',
    en: 'Google Sheets OK',
    es: 'Google Sheets OK',
    it: 'Google Sheets OK',
  },
  'sidebar.sheetsOffline': {
    pt: 'Sheets: Offline',
    en: 'Sheets: Offline',
    es: 'Sheets: Offline',
    it: 'Sheets: Offline',
  },
  'sidebar.sheetsNotConfigured': {
    pt: 'Sheets Não Configurado',
    en: 'Sheets Not Configured',
    es: 'Sheets No Configurado',
    it: 'Sheets Non Configurato',
  },
  'sidebar.offlineQueue': {
    pt: 'Fila Offline',
    en: 'Offline Queue',
    es: 'Cola Offline',
    it: 'Coda Offline',
  },
  'sidebar.awaitingSync': {
    pt: 'Aguardando sincronização',
    en: 'Awaiting sync',
    es: 'Esperando sincronización',
    it: 'In attesa di sincronizzazione',
  },
  'nav.users': {
    pt: 'Utilizadores & Contas',
    en: 'Users & Accounts',
    es: 'Usuarios y Cuentas',
    it: 'Utenti e Account',
  },
  'topbar.offlineTooltip': {
    pt: 'Modo Offline: Operações guardadas localmente',
    en: 'Offline Mode: Operations saved locally',
    es: 'Modo Offline: Operaciones guardadas localmente',
    it: 'Modalità Offline: Operazioni salvate localmente',
  },
  'topbar.syncedSheetsTooltip': {
    pt: 'Sincronizado com Google Sheets (Clique para sincronizar)',
    en: 'Synced with Google Sheets (Click to sync)',
    es: 'Sincronizado con Google Sheets (Clic para sincronizar)',
    it: 'Sincronizzato con Google Sheets (Clicca per sincronizzare)',
  },
  'topbar.configureSheetsTooltip': {
    pt: 'Configurar Google Sheets',
    en: 'Configure Google Sheets',
    es: 'Configurar Google Sheets',
    it: 'Configura Google Sheets',
  },
  'topbar.updateBadgeTooltip': {
    pt: 'Clique para atualizar os dados a partir do ficheiro mais recente melhorado no servidor',
    en: 'Click to update data from the latest improved file on server',
    es: 'Haga clic para actualizar los datos desde el archivo más reciente en el servidor',
    it: 'Clicca per aggiornare i dati dal file più recente sul server',
  },
  'topbar.updateData': {
    pt: 'Atualizar Dados',
    en: 'Update Data',
    es: 'Actualizar Datos',
    it: 'Aggiorna Dati',
  },
  'topbar.updatingData': {
    pt: 'A atualizar...',
    en: 'Updating...',
    es: 'Actualizando...',
    it: 'Aggiornamento...',
  },
  'topbar.sheetsOk': {
    pt: 'Sheets OK',
    en: 'Sheets OK',
    es: 'Sheets OK',
    it: 'Sheets OK',
  },
  'common.openMenu': {
    pt: 'Abrir menu',
    en: 'Open menu',
    es: 'Abrir menú',
    it: 'Apri menu',
  },
  'cat.clickToFilter': {
    pt: 'Clique para filtrar inventário',
    en: 'Click to filter inventory',
    es: 'Haga clic para filtrar inventario',
    it: 'Clicca per filtrare inventario',
  },
  'cat.tapToFilter': {
    pt: 'Toque p/ filtrar',
    en: 'Tap to filter',
    es: 'Toque para filtrar',
    it: 'Tocca per filtrare',
  },
  'modal.typeOrSelectCode': {
    pt: '(Digite ou selecione o código)',
    en: '(Type or select code)',
    es: '(Escriba o seleccione el código)',
    it: '(Digita o seleziona il codice)',
  },
  'audit.colDescription': {
    pt: 'DESCRIÇÃO DO MATERIAL',
    en: 'MATERIAL DESCRIPTION',
    es: 'DESCRIPCIÓN DEL MATERIAL',
    it: 'DESCRIZIONE DEL MATERIALE',
  },
  'audit.colNotes': {
    pt: 'OBSERVAÇÕES / ESTADO',
    en: 'NOTES / CONDITION',
    es: 'OBSERVACIONES / ESTADO',
    it: 'NOTE / CONDIZIONE',
  },
  'pwa.installAdvice': {
    pt: 'Pode aceitar e confirmar! No sistema Android e Google Chrome, a opção "Adicionar ao ecrã inicial / Adicionar atalho" instala o aplicativo WebAPK oficial da RENCO Pemba.',
    en: 'You can accept and confirm! On Android and Google Chrome, "Add to Home screen / Add shortcut" installs the official RENCO Pemba WebAPK app.',
    es: '¡Puede aceptar y confirmar! En Android y Google Chrome, "Añadir a pantalla de inicio" instala la aplicación WebAPK oficial de RENCO Pemba.',
    it: 'Puoi accettare e confermare! Su Android e Google Chrome, "Aggiungi a schermata home" installa l\'app WebAPK ufficiale di RENCO Pemba.',
  },
  'pwa.stepChrome1': {
    pt: 'Toque na opção "Instalar aplicativo" ou "Adicionar ao ecrã principal".',
    en: 'Tap "Install app" or "Add to Home screen".',
    es: 'Toque en "Instalar aplicación" o "Añadir a pantalla de inicio".',
    it: 'Tocca "Installa applicazione" o "Aggiungi a schermata principale".',
  },
  'pwa.stepChrome2': {
    pt: 'Confirme tocando em "Instalar" ou "Adicionar".',
    en: 'Confirm by tapping "Install" or "Add".',
    es: 'Confirme tocando en "Instalar" o "Añadir".',
    it: 'Conferma toccando "Installa" o "Aggiungi".',
  },
  'pwa.stepSafari': {
    pt: 'Deslize e selecione "Adicionar ao ecrã principal".',
    en: 'Scroll and select "Add to Home Screen".',
    es: 'Deslice y seleccione "Añadir a pantalla de inicio".',
    it: 'Scorri e seleziona "Aggiungi alla schermata principale".',
  },
  'entradas.allProjects': {
    pt: 'Todos Projetos',
    en: 'All Projects',
    es: 'Todos los Proyectos',
    it: 'Tutti i Progetti',
  },
  'entradas.entryDate': {
    pt: 'Data da Entrada',
    en: 'Entry Date',
    es: 'Fecha de Entrada',
    it: 'Data di Entrata',
  },
  'entradas.entryCard': {
    pt: 'Ficha de Entrada',
    en: 'Entry Record Sheet',
    es: 'Ficha de Entrada',
    it: 'Scheda di Entrata',
  },
  'entradas.priceRestricted': {
    pt: 'Informação de preços e valor financeiro de entrada restrita à Gestão de Armazém.',
    en: 'Price and financial entry values are restricted to Warehouse Management.',
    es: 'Información de precios y valor financiero de entrada restringida a la Gestión de Almacén.',
    it: 'Informazioni sui prezzi e sul valore finanziario di entrata riservate alla Gestione di Magazzino.',
  },
  'entradas.supplier': {
    pt: 'Fornecedor:',
    en: 'Supplier:',
    es: 'Proveedor:',
    it: 'Fornitore:',
  },
  'entradas.notes': {
    pt: 'Observações:',
    en: 'Notes:',
    es: 'Observaciones:',
    it: 'Note:',
  },
  'saidas.allCostCenters': {
    pt: 'Todos Projectos C.C',
    en: 'All Cost Centers / Projects',
    es: 'Todos Proyectos C.C',
    it: 'Tutti i Centri di Costo / Progetti',
  },
  'saidas.outputCard': {
    pt: 'Ficha de Saída',
    en: 'Outflow Record Sheet',
    es: 'Ficha de Salida',
    it: 'Scheda di Uscita',
  },
  'saidas.priceRestricted': {
    pt: 'Informação de preços e valor financeiro de saída restrita à Gestão de Armazém.',
    en: 'Price and financial outflow values are restricted to Warehouse Management.',
    es: 'Información de precios y valor financiero de salida restringida a la Gestión de Almacén.',
    it: 'Informazioni sui prezzi e sul valore finanziario di uscita riservate alla Gestione di Magazzino.',
  },
  'saidas.materialDescription': {
    pt: 'Descrição do Material',
    en: 'Material Description',
    es: 'Descripción del Material',
    it: 'Descrizione del Materiale',
  },
  'inv.inflowTab': {
    pt: 'Entrada',
    en: 'Inflow',
    es: 'Entrada',
    it: 'Entrata',
  },
  'inv.outflowTab': {
    pt: 'Saída',
    en: 'Outflow',
    es: 'Salida',
    it: 'Uscita',
  },
  'inv.supplier': {
    pt: 'Fornecedor',
    en: 'Supplier',
    es: 'Proveedor',
    it: 'Fornitore',
  },
  'inv.warehouseFlows': {
    pt: 'Entradas e Saídas em Armazém',
    en: 'Warehouse Inflows and Outflows',
    es: 'Entradas y Salidas en Almacén',
    it: 'Entrate e Uscite in Magazzino',
  },
  'inv.pricesRestricted': {
    pt: 'Valores financeiros e preços unitários/totais restritos à Gestão de Armazém.',
    en: 'Financial values and unit/total prices restricted to Warehouse Management.',
    es: 'Valores financieros y precios unitarios/totales restringidos a la Gestión de Almacén.',
    it: 'Valori finanziari e prezzi unitari/totali riservati alla Gestione di Magazzino.',
  },
  'inv.notes': {
    pt: 'Observações',
    en: 'Notes',
    es: 'Observaciones',
    it: 'Note',
  },
  'inv.selectPdf': {
    pt: 'Selecionar este Artigo para Exportar em PDF',
    en: 'Select this Item to Export to PDF',
    es: 'Seleccionar este Artículo para Exportar en PDF',
    it: 'Seleziona questo Articolo per Esportare in PDF',
  },
  'login.enterWarehouse': {
    pt: 'Entrar no Armazém',
    en: 'Enter Warehouse',
    es: 'Entrar al Almacén',
    it: 'Accedi al Magazzino',
  },
  'rda.allStatuses': {
    pt: 'Todos os Status',
    en: 'All Statuses',
    es: 'Todos los Estados',
    it: 'Tutti gli Stati',
  },
  'rda.colDesc': {
    pt: 'Descrição / Artigo',
    en: 'Description / Item',
    es: 'Descripción / Artículo',
    it: 'Descrizione / Articolo',
  },
  'rda.colSupplierLocation': {
    pt: 'Fornecedor & Local',
    en: 'Supplier & Location',
    es: 'Proveedor y Ubicación',
    it: 'Fornitore e Posizione',
  },
  'rda.fullDescription': {
    pt: 'Descrição Completa',
    en: 'Full Description',
    es: 'Descripción Completa',
    it: 'Descrizione Completa',
  },
  'rda.pendingQtyMissing': {
    pt: 'Qtd Pendente (Em Falta)',
    en: 'Pending Qty (Missing)',
    es: 'Cant. Pendiente (Faltante)',
    it: 'Q.tà In Sospeso (Mancante)',
  },
  'rda.syncGuideText': {
    pt: 'Para visualizar a lista completa de RDAs já feitas com todos os seus detalhes, sincronize com a folha de cálculo oficial do Google Sheets ou importe o ficheiro Excel original',
    en: 'To view the complete list of previous RDAs with all details, sync with the official Google Sheets or import the original Excel file',
    es: 'Para ver la lista completa de RDAs con todos los detalles, sincronice con Google Sheets oficial o importe el archivo Excel original',
    it: 'Per visualizzare l\'elenco completo delle RDA precedenti con tutti i dettagli, sincronizza con Google Sheets ufficiale o importa il file Excel originale',
  },
  'reports.greenVsOrange': {
    pt: 'Verde (Entrada) vs Laranja (Saída)',
    en: 'Green (Inflow) vs Orange (Outflow)',
    es: 'Verde (Entrada) vs Naranja (Salida)',
    it: 'Verde (Entrata) vs Arancione (Uscita)',
  },
  'reports.cyanVsRed': {
    pt: 'Ciano (Entrada) vs Vermelho (Consumo)',
    en: 'Cyan (Inflow) vs Red (Consumption)',
    es: 'Cian (Entrada) vs Rojo (Consumo)',
    it: 'Ciano (Entrata) vs Rosso (Consumo)',
  },
  'reports.inWarehouse': {
    pt: 'Em armazém',
    en: 'In warehouse',
    es: 'En almacén',
    it: 'In magazzino',
  },
  'reports.colDescShort': {
    pt: 'Descrição / Short Text',
    en: 'Description / Short Text',
    es: 'Descripción / Texto Breve',
    it: 'Descrizione / Testo Breve',
  },
  'users.projectPemba': {
    pt: 'Projeto 8900 • Armazém Pemba',
    en: 'Project 8900 • Pemba Warehouse',
    es: 'Proyecto 8900 • Almacén Pemba',
    it: 'Progetto 8900 • Magazzino Pemba',
  },
  'users.allLevels': {
    pt: 'Todos os Níveis',
    en: 'All Levels',
    es: 'Todos los Niveles',
    it: 'Tutti i Livelli',
  },
  'users.allStates': {
    pt: 'Todos os Estados',
    en: 'All States',
    es: 'Todos los Estados',
    it: 'Tutti gli Stati',
  },
  'users.controlActions': {
    pt: 'Ações de Controlo',
    en: 'Control Actions',
    es: 'Acciones de Control',
    it: 'Azioni di Controllo',
  },
  'users.updateNow': {
    pt: 'Atualizar Agora',
    en: 'Update Now',
    es: 'Actualizar Ahora',
    it: 'Aggiorna Ora',
  },
  'users.allUsers': {
    pt: 'Todos os Utilizadores',
    en: 'All Users',
    es: 'Todos los Usuarios',
    it: 'Tutti gli Utenti',
  },
  'users.permissionsDesc': {
    pt: 'Defina os acessos e permissões para o Armazém Pemba.',
    en: 'Define access and permissions for Pemba Warehouse.',
    es: 'Defina los accesos y permisos para el Almacén Pemba.',
    it: 'Definisci accessi e permessi per il Magazzino Pemba.',
  },
  'users.deleteModalTitle': {
    pt: 'Eliminar Conta de Utilizador?',
    en: 'Delete User Account?',
    es: '¿Eliminar Cuenta de Usuario?',
    it: 'Eliminare Account Utente?',
  },
  'settings.loadExcelNow': {
    pt: 'Carregar Ficheiro Excel (.xlsx) Agora',
    en: 'Load Excel File (.xlsx) Now',
    es: 'Cargar Archivo Excel (.xlsx) Ahora',
    it: 'Carica File Excel (.xlsx) Ora',
  },
  'settings.codeCopied': {
    pt: 'Código Copiado!',
    en: 'Code Copied!',
    es: '¡Código Copiado!',
    it: 'Codice Copiato!',
  },
  'settings.googleUrlChangeNotice': {
    pt: 'Ao clicar em Implementar > Nova implementação (ou ao editar), o Google gera um novo link de URL (o código AKfycb... muda!). Se retificou no Google mas não copiou o link novo para o campo abaixo, o aplicativo continua a tentar ligar-se à versão antiga!',
    en: 'When clicking Deploy > New deployment (or editing), Google creates a new URL link (the AKfycb... code changes!). If you modified code in Google but did not copy the new link below, the app will keep trying to connect to the old version!',
    es: 'Al hacer clic en Implementar > Nueva implementación (o editar), Google genera un nuevo enlace URL (¡el código AKfycb... cambia!). Si corrigió en Google pero no copió el enlace nuevo abajo, ¡la aplicación seguirá intentando conectarse a la versión anterior!',
    it: 'Cliccando su Distribuisci > Nuova distribuzione (o modificando), Google genera un nuovo link URL (il codice AKfycb... cambia!). Se hai modificato in Google ma non hai copiato il nuovo link sotto, l\'app continuerà a tentare la connessione alla vecchia versione!',
  },
  'settings.driveStep1': {
    pt: 'Abra a sua folha de cálculo no Google Drive (ex: "GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900").',
    en: 'Open your spreadsheet in Google Drive (e.g. "GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900").',
    es: 'Abra su hoja de cálculo en Google Drive (ej: "GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900").',
    it: 'Apri il tuo foglio di calcolo in Google Drive (es: "GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900").',
  },
  'settings.driveStep2': {
    pt: 'Apague qualquer código que lá esteja e cole o código copiado pelo botão "Copiar Script (Code.gs v2.6)" acima.',
    en: 'Delete any code there and paste the code copied using the "Copy Script (Code.gs v2.6)" button above.',
    es: 'Borre cualquier código que haya allí y pegue el código copiado con el botón "Copiar Script (Code.gs v2.6)" arriba.',
    it: 'Cancella qualsiasi codice presente e incolla il codice copiato tramite il pulsante "Copia Script (Code.gs v2.6)" in alto.',
  },
  'error.boundaryTitle': {
    pt: 'Instabilidade evitada com sucesso',
    en: 'Instability avoided successfully',
    es: 'Inestabilidad evitada con éxito',
    it: 'Instabilità evitata con successo',
  },
  'error.boundaryDesc': {
    pt: 'A aplicação impediu que a tela ficasse em branco. Clique no botão abaixo para restaurar a visualização.',
    en: 'The application prevented a blank screen. Click the button below to restore the view.',
    es: 'La aplicación evitó una pantalla en blanco. Haga clic en el botón de abajo para restaurar la vista.',
    it: 'L\'applicazione ha evitato una schermata vuota. Clicca sul pulsante sottostante per ripristinare la visualizzazione.',
  },
  'error.restoreReload': {
    pt: 'Restaurar e Recarregar',
    en: 'Restore and Reload',
    es: 'Restaurar y Recargar',
    it: 'Ripristina e Ricarica',
  },
  'error.clearCacheReload': {
    pt: 'Limpar Cache Local e Recarregar',
    en: 'Clear Local Cache and Reload',
    es: 'Limpiar Caché Local y Recargar',
    it: 'Cancella Cache Locale e Ricarica',
  },
  'error.sectionTitle': {
    pt: 'Instabilidade temporária nesta secção',
    en: 'Temporary instability in this section',
    es: 'Inestabilidad temporal en esta sección',
    it: 'Instabilità temporanea in questa sezione',
  },
  'error.sectionDesc': {
    pt: 'Os restantes módulos e dados da aplicação continuam ativos. Pode tentar recarregar esta secção.',
    en: 'The remaining modules and data remain active. You can try reloading this section.',
    es: 'Los demás módulos y datos siguen activos. Puede intentar recargar esta sección.',
    it: 'I restanti moduli e dati rimangono attivi. Puoi provare a ricaricare questa sezione.',
  },
  'error.reloadSection': {
    pt: 'Recarregar Secção',
    en: 'Reload Section',
    es: 'Recargar Sección',
    it: 'Ricarica Sezione',
  },
  'app.downloadUpdateFailed': {
    pt: 'Não foi possível descarregar a atualização',
    en: 'Unable to download update',
    es: 'No se pudo descargar la actualización',
    it: 'Impossibile scaricare l\'aggiornamento',
  },
  'app.downloadUpdateFailedDesc': {
    pt: 'O dispositivo não conseguiu descarregar os dados. Verifique a sua ligação Wi-Fi ou de dados móveis e tente novamente.',
    en: 'Device could not download data. Check Wi-Fi or mobile data and try again.',
    es: 'El dispositivo no pudo descargar los datos. Verifique su conexión Wi-Fi o datos móviles e intente de nuevo.',
    it: 'Il dispositivo non è riuscito a scaricare i dati. Controlla la connessione Wi-Fi o dati mobili e riprova.',
  },
  'app.downloadUpdateError': {
    pt: 'Erro ao descarregar atualização',
    en: 'Error downloading update',
    es: 'Error al descargar actualización',
    it: 'Errore durante il download dell\'aggiornamento',
  },
  'app.backupRestoredTitle': {
    pt: 'Cópia de Segurança Restaurada',
    en: 'Backup Restored',
    es: 'Copia de Seguridad Restaurada',
    it: 'Copia di Backup Ripristinata',
  },
  'app.backupRestoredDesc': {
    pt: 'Base de dados ativa restaurada com sucesso',
    en: 'Active database restored successfully',
    es: 'Base de datos activa restaurada con éxito',
    it: 'Database attivo ripristinato con successo',
  },
  'app.fixedSavedTitle': {
    pt: '📌 Ficheiro Fixo Guardado com Sucesso!',
    en: '📌 Fixed File Saved Successfully!',
    es: '📌 ¡Archivo Fijo Guardado con Éxito!',
    it: '📌 File Fisso Salvato con Successo!',
  },
  'app.fixedSavedDesc': {
    pt: 'O ficheiro está fixado permanentemente e abre automaticamente no telemóvel ao instalar a aplicação, sem pedir sincronizações.',
    en: 'File permanently fixed and opens automatically on mobile upon installing the app without asking to sync.',
    es: 'El archivo está fijado permanentemente y abre automáticamente en el móvil al instalar la aplicación, sin pedir sincronizaciones.',
    it: 'Il file è fissato in modo permanente e si apre automaticamente su smartphone all\'installazione dell\'app, senza richiedere sincronizzazioni.',
  },
  'app.restrictedTitle': {
    pt: 'Acesso Restrito',
    en: 'Restricted Access',
    es: 'Acceso Restringido',
    it: 'Accesso Riservato',
  },
  'app.restrictedSheetsUrl': {
    pt: 'Apenas o Warehouse Manager pode configurar a URL da folha Google Sheets.',
    en: 'Only Warehouse Manager can configure Google Sheets URL.',
    es: 'Solo el Warehouse Manager puede configurar la URL de Google Sheets.',
    it: 'Solo il Warehouse Manager può configurare l\'URL di Google Sheets.',
  },
  'app.restrictedClearDb': {
    pt: 'Apenas o Warehouse Manager tem autorização para limpar a base de dados do armazém.',
    en: 'Only Warehouse Manager is authorized to clear warehouse database.',
    es: 'Solo el Warehouse Manager tiene autorización para borrar la base de datos.',
    it: 'Solo il Warehouse Manager è autorizzato a cancellare il database.',
  },
  'app.rdaStatusChangedOffline': {
    pt: 'Estado da RDA {0} Alterado (Offline)',
    en: 'RDA {0} Status Changed (Offline)',
    es: 'Estado de RDA {0} Cambiado (Offline)',
    it: 'Stato di RDA {0} Modificato (Offline)',
  },
  'app.rdaStatusChangedOfflineDesc': {
    pt: 'O status foi atualizado para "{0}" localmente e guardado na fila de sincronização.',
    en: 'Status updated to "{0}" locally and queued for synchronization.',
    es: 'El estado se actualizó a "{0}" localmente y se guardó en la cola de sincronización.',
    it: 'Lo stato è stato aggiornato a "{0}" localmente e aggiunto alla coda di sincronizzazione.',
  },
  'app.rdaQtyAdjustedOffline': {
    pt: 'Qtd da RDA {0} Ajustada (Offline)',
    en: 'RDA {0} Qty Adjusted (Offline)',
    es: 'Cant. de RDA {0} Ajustada (Offline)',
    it: 'Q.tà RDA {0} Modificata (Offline)',
  },
  'app.rdaQtyAdjustedOfflineDesc': {
    pt: 'A quantidade recebida foi atualizada para {0} localmente e adicionada à fila de sincronização.',
    en: 'Received quantity updated to {0} locally and added to sync queue.',
    es: 'La cantidad recibida se actualizó a {0} localmente y se añadió a la cola de sincronización.',
    it: 'La quantità ricevuta è stata aggiornata a {0} localmente e aggiunta alla coda di sincronizzazione.',
  },
};

// 3. Merge new translations into each language
for (const [key, trans] of Object.entries(newTranslations)) {
  pt[key] = trans.pt;
  en[key] = trans.en;
  es[key] = trans.es;
  it[key] = trans.it;
}

// Ensure all keys that exist in PT also exist in EN, ES, IT with reasonable fallbacks
const allKeys = Object.keys(pt).sort();

for (const k of allKeys) {
  if (!en[k]) en[k] = pt[k];
  if (!es[k]) es[k] = pt[k];
  if (!it[k]) it[k] = pt[k];
}

console.log(`Final keys count - PT: ${Object.keys(pt).length}, EN: ${Object.keys(en).length}, ES: ${Object.keys(es).length}, IT: ${Object.keys(it).length}`);

// 4. Generate pristine TypeScript file
function escapeString(str) {
  return (str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function formatDict(dict) {
  const lines = [];
  for (const k of allKeys) {
    const val = escapeString(dict[k] || pt[k] || k);
    lines.push(`    '${k}': '${val}',`);
  }
  return lines.join('\n');
}

const fileHeader = `import { Language } from './types';

export const translations: Record<Language, Record<string, string>> = {
  pt: {
${formatDict(pt)}
  },
  en: {
${formatDict(en)}
  },
  es: {
${formatDict(es)}
  },
  it: {
${formatDict(it)}
  },
};
`;

fs.writeFileSync(filePath, fileHeader, 'utf8');
console.log('Successfully wrote translations.ts with 100% synchronized keys!');
