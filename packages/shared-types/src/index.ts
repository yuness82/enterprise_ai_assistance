export enum PrincipalType {
  SSO_AUTHENTICATED = 'SSO_AUTHENTICATED',
  LOCAL_AUTHENTICATED = 'LOCAL_AUTHENTICATED',
  ANONYMOUS_PUBLIC = 'ANONYMOUS_PUBLIC',
  SYSTEM_SERVICE = 'SYSTEM_SERVICE',
}

export enum IdentityMode {
  SSO_INTEGRATED = 'SSO_INTEGRATED',
  STANDALONE = 'STANDALONE',
}

export enum SsoStrategy {
  API_ONLY = 'API_ONLY',
  DB_ONLY = 'DB_ONLY',
  API_AND_DB = 'API_AND_DB',
}

export enum DatabaseEngine {
  POSTGRES = 'POSTGRES',
  MSSQL = 'MSSQL',
  ORACLE = 'ORACLE',
  MYSQL = 'MYSQL',
}

export enum SystemRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  USER = 'USER',
  PUBLIC = 'PUBLIC',
}

export enum DocumentClassification {
  PUBLIC = 'PUBLIC',
  INTERNAL = 'INTERNAL',
  RESTRICTED = 'RESTRICTED',
  CONFIDENTIAL = 'CONFIDENTIAL',
}

export enum DocumentStatus {
  DRAFT = 'DRAFT',
  PROCESSING = 'PROCESSING',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  PUBLISHED = 'PUBLISHED',
  REJECTED = 'REJECTED',
  ARCHIVED = 'ARCHIVED',
  OBSOLETE = 'OBSOLETE',
  REPLACED = 'REPLACED',
}

export interface ResolvedPrincipal {
  principalId: string;
  principalType: PrincipalType;
  username: string;
  displayName?: string;
  roles: string[];
  permissions: string[];
  allowedApplications: string[];
  sessionId?: string;
  isAnonymous: boolean;
}

export interface WidgetContextHint {
  applicationCode: string;
  currentRoute?: string;
  currentMenuCode?: string;
  pageTitle?: string;
  locale?: string;
}

export interface CitationItem {
  documentId: string;
  title: string;
  version: number;
  page?: number;
  section?: string;
  article?: string;
  excerpt: string;
  score: number;
}

export interface NavigationSuggestion {
  menuId: string;
  applicationCode: string;
  menuCode: string;
  title: string;
  route: string;
  fullUrl?: string;
  confidence: number;
  isPublic: boolean;
}

export interface ChatResponsePayload {
  conversationId: string;
  messageId: string;
  answer: string;
  citations: CitationItem[];
  navigationSuggestions: NavigationSuggestion[];
  principalType: PrincipalType;
  latencyMs: number;
  storageWarning?: string;
}

export enum ConversationStatus {
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
  EXPIRED = 'EXPIRED',
}

export enum ConversationStorageFailurePolicy {
  FAIL_CLOSED = 'FAIL_CLOSED',
  FAIL_OPEN_WITH_AUDIT = 'FAIL_OPEN_WITH_AUDIT',
}

export interface ConversationMessageRecord {
  messageId: string;
  role: 'USER' | 'ASSISTANT' | 'SYSTEM';
  content: string;
  timestamp: string;
  responseDurationMs?: number;
  modelId?: string;
  tokenUsage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
  retrievedDocumentIds?: string[];
  citations?: CitationItem[];
  navigationSuggestions?: NavigationSuggestion[];
  error?: string;
}

export interface ConversationDocumentRecord {
  conversationId: string;
  principalType: PrincipalType;
  userId?: string;
  username?: string;
  applicationCode: string;
  applicationName?: string;
  sessionId?: string;
  title: string;
  messages: ConversationMessageRecord[];
  createdAt: string;
  updatedAt: string;
  status: ConversationStatus;
  language: string;
  isAnonymous: boolean;
  contextMetadata?: Record<string, unknown>;
}

export interface RetentionPolicyConfig {
  globalRetentionDays: number | null; // null = indefinite when explicitly permitted
  publicRetentionDays: number;
  perApplicationDays: Record<string, number>;
  autoCleanupEnabled: boolean;
  cleanupIntervalMinutes: number;
  backupRetentionDays: number;
}

