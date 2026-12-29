import useSWR from 'swr';
import { useTagApi, type Capabilities } from '../api';

const fallback: Capabilities = { tags: false, presign: false, trash: false, buckets: false };

export function useTagCapabilities() {
  const api = useTagApi();

  const { data, ...rest } = useSWR<Capabilities>('storage:capabilities', () => api.getCapabilities());

  // Until the server has answered, "no Trash" is not known: nothing permanent may follow from the fallback.
  return { data: data ?? fallback, known: !!data, ...rest };
}
