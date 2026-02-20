import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { UIDChip } from '../UIDChip';

// Mock clipboard API
Object.assign(navigator, {
  clipboard: {
    writeText: jest.fn(),
  },
});

describe('UIDChip', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders UID correctly', () => {
    render(<UIDChip uid={12345} />);
    expect(screen.getByText('12345')).toBeInTheDocument();
  });

  it('renders with label when provided', () => {
    render(<UIDChip uid={12345} label="Entity" />);
    expect(screen.getByText('Entity: 12345')).toBeInTheDocument();
  });

  it('copies UID to clipboard when clicked', async () => {
    const writeTextMock = navigator.clipboard.writeText as jest.Mock;
    
    render(<UIDChip uid={12345} copyable={true} />);
    
    const chip = screen.getByText('12345');
    fireEvent.click(chip);
    
    expect(writeTextMock).toHaveBeenCalledWith('12345');
  });

  it('shows success message after copying', async () => {
    const writeTextMock = navigator.clipboard.writeText as jest.Mock;
    writeTextMock.mockResolvedValue(undefined);
    
    render(<UIDChip uid={12345} copyable={true} />);
    
    const chip = screen.getByText('12345');
    fireEvent.click(chip);
    
    await waitFor(() => {
      expect(screen.getByText(/copied to clipboard/i)).toBeInTheDocument();
    });
  });

  it('does not show copy functionality when disabled', () => {
    render(<UIDChip uid={12345} copyable={false} />);
    
    const chip = screen.getByText('12345');
    fireEvent.click(chip);
    
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('handles clipboard write failure gracefully', async () => {
    const writeTextMock = navigator.clipboard.writeText as jest.Mock;
    writeTextMock.mockRejectedValue(new Error('Clipboard error'));
    
    // Mock document.execCommand as fallback
    document.execCommand = jest.fn();
    
    render(<UIDChip uid={12345} copyable={true} />);
    
    const chip = screen.getByText('12345');
    fireEvent.click(chip);
    
    await waitFor(() => {
      expect(document.execCommand).toHaveBeenCalledWith('copy');
    });
  });
});