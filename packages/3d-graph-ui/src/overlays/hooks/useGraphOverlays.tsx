import { useEffect, useState } from 'react';
import { useStores } from '../../context/RootStoreContext';
import { useOverlay, useConditionalOverlay } from './useOverlay';
import { NodeData } from '../../types';

/**
 * Hook that integrates overlay system with the existing graph state.
 * Provides basic overlays for selected nodes and hover states.
 */
export const useGraphOverlays = (enabled: boolean = true) => {
  const {
    selectedNode,
    hoveredNode,
    nodeData,
    getNodeColor
  } = useStores();

  // Get node position helper
  const getNodePosition = (nodeId: number | null) => {
    if (!nodeId) return null;
    const node = nodeData.get(nodeId);
    if (!node?.pos) return null;
    return {
      x: node.pos.x,
      y: node.pos.y,
      z: node.pos.z || 0
    };
  };

  // Selected node tooltip
  const selectedNodeTooltip = useConditionalOverlay(
    enabled && selectedNode !== null,
    {
      type: 'html',
      content: selectedNode ? (
        <div className="overlay-tooltip">
          <strong>Selected Node</strong><br />
          ID: {selectedNode}<br />
          Name: {nodeData.get(selectedNode)?.name || 'Unknown'}
        </div>
      ) : null,
      position: selectedNode ? {
        anchor: 'world',
        coordinates: getNodePosition(selectedNode) || { x: 0, y: 0, z: 0 },
        offset: { x: 20, y: -50, z: 0 }
      } : undefined,
      className: 'overlay-fade-in'
    }
  );

  // Hovered node tooltip
  const hoveredNodeTooltip = useConditionalOverlay(
    enabled && hoveredNode !== null && hoveredNode !== selectedNode,
    {
      type: 'html',
      content: hoveredNode ? (
        <div className="overlay-tooltip" style={{ backgroundColor: 'rgba(255, 255, 255, 0.9)', color: '#333' }}>
          <strong>{nodeData.get(hoveredNode)?.name || `Node ${hoveredNode}`}</strong><br />
          <small>Click to select</small>
        </div>
      ) : null,
      position: hoveredNode ? {
        anchor: 'world',
        coordinates: getNodePosition(hoveredNode) || { x: 0, y: 0, z: 0 },
        offset: { x: 15, y: -30, z: 0 }
      } : undefined,
      className: 'overlay-slide-in'
    }
  );

  return {
    selectedNodeTooltip,
    hoveredNodeTooltip,
    // Utility functions for custom overlays
    getNodePosition,
    getNodeData: (nodeId: number | null) => nodeId ? nodeData.get(nodeId) : null
  };
};

/**
 * Hook for more advanced graph overlays with additional features
 */
export const useAdvancedGraphOverlays = (options: {
  enabled?: boolean;
  showConnections?: boolean;
  showBadges?: boolean;
} = {}) => {
  const { enabled = true, showConnections = false, showBadges = false } = options;
  const { nodeData, edgeData, selectedNode } = useStores();

  // Get connected nodes for the selected node
  const getConnectedNodes = (nodeId: number | null) => {
    if (!nodeId) return [];
    
    const connections: number[] = [];
    Array.from(edgeData.values()).forEach(edge => {
      if (edge.source === nodeId && !connections.includes(edge.target)) {
        connections.push(edge.target);
      }
      if (edge.target === nodeId && !connections.includes(edge.source)) {
        connections.push(edge.source);
      }
    });
    
    return connections;
  };

  // Connection indicators for selected node
  const connectedNodes = selectedNode ? getConnectedNodes(selectedNode) : [];
  
  const connectionIndicators = connectedNodes.map((nodeId, index) => {
    const node = nodeData.get(nodeId);
    if (!node?.pos) return null;

    return useConditionalOverlay(
      enabled && showConnections && selectedNode !== null,
      {
        type: 'html',
        content: (
          <div className="overlay-badge" style={{ 
            backgroundColor: '#28a745',
            fontSize: '10px'
          }}>
            Connected
          </div>
        ),
        position: {
          anchor: 'world',
          coordinates: { x: node.pos.x, y: node.pos.y, z: node.pos.z || 0 },
          offset: { x: 0, y: 20, z: 0 }
        },
        className: 'overlay-fade-in'
      }
    );
  }).filter(Boolean);

  // Node count badge
  const nodeCountBadge = useConditionalOverlay(
    enabled && showBadges,
    {
      type: 'html',
      content: (
        <div className="overlay-panel" style={{ 
          position: 'fixed',
          top: '20px',
          left: '20px',
          zIndex: 1000
        }}>
          <h4 style={{ margin: '0 0 10px 0' }}>Graph Stats</h4>
          <div>Nodes: {nodeData.size}</div>
          <div>Edges: {edgeData.size}</div>
          {selectedNode && (
            <div>Selected: {selectedNode}</div>
          )}
        </div>
      ),
      position: {
        anchor: 'screen',
        coordinates: { x: 0, y: 0 }
      }
    }
  );

  return {
    connectionIndicators,
    nodeCountBadge,
    connectedNodeCount: connectedNodes.length,
    totalNodes: nodeData.size,
    totalEdges: edgeData.size
  };
};