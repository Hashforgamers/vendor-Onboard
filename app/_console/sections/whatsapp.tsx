'use client';

import WhatsAppSettings from '../../whatsapp-settings';
import { apiRequest } from '../lib';

export default function WhatsAppSection() {
  return <WhatsAppSettings api={apiRequest} />;
}
