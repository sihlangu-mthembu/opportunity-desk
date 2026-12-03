import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Heading, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [status, setStatus] = useState(null);
  useEffect(() => { invoke('ping').then(setStatus); }, []);
  return (
    <>
      <Heading as="h1">Opportunity Desk</Heading>
      <Text>{status ? `Backend connected at ${status.at}` : 'Connecting...'}</Text>
    </>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
